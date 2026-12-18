"use client";

import * as React from "react";
import { useSearchParams } from "react-router-dom";
import {
  useApiConfig,
  useSaveApiConfig,
  useTestApiConnection,
  useAliExpressAuthorizeUrl,
  useAliExpressStatus,
  useRefreshAliExpressToken,
} from "@/services/api-hooks";
import { useToast } from "@/hooks/use-toast";
import { API_BASE } from "@/services/api";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  ShieldCheck,
  AlertTriangle,
  Link,
  RefreshCw,
  KeyRound,
  Lock,
  ListChecks,
  Database,
} from "lucide-react";
import { cn } from "@/lib/utils";

type BannerTone = "success" | "warning" | "danger" | "info" | "neutral";

const BANNER_TONES: Record<
  BannerTone,
  { border: string; tile: string; icon: string }
> = {
  success: {
    border: "border-l-success",
    tile: "bg-success-soft text-success-text",
    icon: "h-5 w-5 text-success",
  },
  warning: {
    border: "border-l-warning",
    tile: "bg-warning-soft text-warning-text",
    icon: "h-5 w-5 text-warning",
  },
  danger: {
    border: "border-l-danger",
    tile: "bg-danger-soft text-danger-text",
    icon: "h-5 w-5 text-danger",
  },
  info: {
    border: "border-l-info",
    tile: "bg-info-soft text-info-text",
    icon: "h-5 w-5 text-info",
  },
  neutral: {
    border: "border-l-border-strong",
    tile: "bg-surface-secondary text-muted-foreground",
    icon: "h-5 w-5 text-muted-foreground",
  },
};

export function ApiSettingsPage() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    data: config,
    isPending: configPending,
    refetch: refetchConfig,
  } = useApiConfig();
  const { mutateAsync: saveConfigAsync, isPending: saving } =
    useSaveApiConfig();
  const { mutate: testConnection, isPending: testing } = useTestApiConnection();
  const { mutate: getAuthorizeUrl, isPending: gettingUrl } =
    useAliExpressAuthorizeUrl();
  const {
    data: status,
    isPending: statusPending,
    refetch: refetchStatus,
  } = useAliExpressStatus();
  const { mutate: refreshToken, isPending: refreshing } =
    useRefreshAliExpressToken();

  const [form, setForm] = React.useState({
    appKey: "",
    appSecret: "",
  });
  const [formInitialized, setFormInitialized] = React.useState(false);
  const [oauthInProgress, setOauthInProgress] = React.useState(false);

  // The backend returns the authoritative redirect URI. Fall back to the API
  // base (which already ends in /api) rather than the frontend origin.
  const redirectUri =
    (config as any)?.redirectUri ?? `${API_BASE}/auth/aliexpress/callback`;

  // Initialize form once config loads
  React.useEffect(() => {
    if (!configPending && !formInitialized) {
      setForm({
        appKey: config?.appKey ?? "",
        appSecret: "",
      });
      setFormInitialized(true);
    }
  }, [config, configPending, formInitialized]);

  // Keep the form in sync if config changes (e.g., after OAuth callback)
  React.useEffect(() => {
    if (formInitialized && config?.appKey) {
      setForm((prev) => ({
        ...prev,
        appKey: prev.appKey || config.appKey || "",
      }));
    }
  }, [config?.appKey, formInitialized]);

  // Handle the OAuth callback redirect (?connected=1 / ?connect_error=...).
  React.useEffect(() => {
    const connected = searchParams.get("connected");
    const err = searchParams.get("connect_error");
    if (!connected && !err) return;

    setOauthInProgress(false);

    if (connected) {
      toast({
        title: "Connected",
        description: "AliExpress authorization completed.",
      });
      refetchConfig();
      refetchStatus();
    } else if (err) {
      toast({
        title: "Connection failed",
        description: err,
        variant: "destructive",
      });
    }

    const next = new URLSearchParams(searchParams);
    next.delete("connected");
    next.delete("connect_error");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Clear oauthInProgress on mount (in case of page refresh during flow)
  React.useEffect(() => {
    if (
      oauthInProgress &&
      !searchParams.get("connected") &&
      !searchParams.get("connect_error")
    ) {
      setOauthInProgress(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const authorize = async (appKey: string) => {
    setOauthInProgress(true);
    getAuthorizeUrl(
      { appKey },
      {
        onSuccess: (data) => {
          // Same-tab redirect: popup blockers can't stop it, and AliExpress
          // sends the user back to /settings after approval.
          window.location.href = data.authorizeUrl;
        },
        onError: (err) => {
          setOauthInProgress(false);
          toast({
            title: "Authorization failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  // Save credentials (optionally with appSecret) - does NOT redirect to AliExpress
  const handleSaveOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    const appKey = form.appKey.trim();
    const appSecret = form.appSecret.trim();
    if (!appKey) {
      toast({
        title: "App Key required",
        description: "Enter your App Key first.",
        variant: "destructive",
      });
      return;
    }
    // Only require appSecret if we don't already have one saved
    if (!appSecret && !config?.appSecretSet) {
      toast({
        title: "App Secret required",
        description: "Enter your App Secret for initial setup.",
        variant: "destructive",
      });
      return;
    }
    try {
      // Only include appSecret in request if user provided a new one
      const payload: { appKey: string; appSecret?: string } = { appKey };
      if (appSecret) {
        payload.appSecret = appSecret;
      }
      await saveConfigAsync(payload);
      toast({
        title: "Saved",
        description: "Credentials saved successfully.",
      });
      // Clear appSecret from form after successful save
      setForm((prev) => ({ ...prev, appSecret: "" }));
    } catch (err) {
      toast({
        title: "Save failed",
        description: extractErrorMessage(err),
        variant: "destructive",
      });
    }
  };

  // One button: save the key (and secret, if typed) then go straight to AliExpress.
  const handleSaveAndAuthorize = async (e: React.FormEvent) => {
    e.preventDefault();
    const appKey = form.appKey.trim();
    const appSecret = form.appSecret.trim();
    if (!appKey) {
      toast({
        title: "App Key required",
        description: "Enter your App Key first.",
        variant: "destructive",
      });
      return;
    }
    if (!appSecret && !config?.appSecretSet) {
      toast({
        title: "App Secret required",
        description: "Enter your App Secret first.",
        variant: "destructive",
      });
      return;
    }
    try {
      // Only include appSecret in request if user provided a new one
      const payload: { appKey: string; appSecret?: string } = { appKey };
      if (appSecret) {
        payload.appSecret = appSecret;
      }
      await saveConfigAsync(payload);
      toast({
        title: "Saved",
        description: "Credentials saved. Redirecting to AliExpress...",
      });
      await authorize(appKey);
    } catch (err) {
      toast({
        title: "Save failed",
        description: extractErrorMessage(err),
        variant: "destructive",
      });
    }
  };

  const handleTest = () => {
    testConnection(undefined, {
      onSuccess: () => {
        toast({
          title: "Connection successful",
          description: "AliExpress API is reachable.",
        });
        refetchStatus();
        refetchConfig();
      },
      onError: (err) => {
        toast({
          title: "Connection failed",
          description: extractErrorMessage(err),
          variant: "destructive",
        });
      },
    });
  };

  // Determine connection state from the dedicated status endpoint
  const connectionState =
    status?.state ?? (config?.isAuthorized ? "authorized" : "not_authorized");
  const connectionMessage =
    status?.message ??
    (config?.isAuthorized ?
      "Connected to AliExpress"
    : "Not connected to AliExpress");

  const getStateLabel = () => {
    if (oauthInProgress) return "Authorizing with AliExpress...";
    switch (connectionState) {
      case "authorized":
        return "API Connected";
      case "expired":
        return "Token Expired — Refresh Available";
      case "refresh_failed":
        return "Refresh Token Expired — Re-authorize Required";
      case "connection_failed":
        return "Connection Failed";
      case "not_authorized":
        return "API Not Authorized";
      case "not_configured":
      default:
        return "API Not Configured";
    }
  };

  const getTone = (): BannerTone => {
    if (oauthInProgress) return "info";
    switch (connectionState) {
      case "authorized":
        return "success";
      case "expired":
        return "warning";
      case "refresh_failed":
      case "connection_failed":
        return "danger";
      case "not_authorized":
        return "warning";
      case "not_configured":
      default:
        return "neutral";
    }
  };

  const getStateIcon = () => {
    const tone = BANNER_TONES[getTone()];
    if (oauthInProgress) {
      return <RefreshCw className={cn(tone.icon, "animate-spin")} />;
    }
    switch (connectionState) {
      case "authorized":
        return <ShieldCheck className={tone.icon} />;
      case "expired":
      case "refresh_failed":
      case "connection_failed":
      case "not_authorized":
      case "not_configured":
      default:
        return <AlertTriangle className={tone.icon} />;
    }
  };

  const tone = BANNER_TONES[getTone()];

  const canSave =
    !configPending &&
    Boolean(form.appKey) &&
    Boolean(form.appSecret || config?.appSecretSet);

  return (
    <div className='space-y-6'>
      <PageHeader
        title='API Settings'
        description='Configure your AliExpress Open Platform credentials to search and import products.'
      />

      {/* Status banner */}
      <Card className={cn("overflow-hidden border-l-4", tone.border)}>
        <CardContent className='flex flex-col gap-4 p-5 sm:flex-row sm:items-center'>
          <div className='flex min-w-0 flex-1 items-center gap-3'>
            <span
              className={cn(
                "flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl",
                tone.tile,
              )}>
              {getStateIcon()}
            </span>
            <div className='min-w-0'>
              <div className='flex flex-wrap items-center gap-2'>
                <p className='font-semibold text-foreground'>
                  {getStateLabel()}
                </p>
                {statusPending && !oauthInProgress && (
                  <Badge variant='secondary'>Checking...</Badge>
                )}
              </div>
              <p className='mt-0.5 text-sm text-muted-foreground'>
                {oauthInProgress ?
                  "Redirecting to AliExpress for approval..."
                : connectionMessage}
              </p>
            </div>
          </div>
          {/* Refresh button for expired/failed states */}
          {(connectionState === "expired" ||
            connectionState === "refresh_failed") &&
            !oauthInProgress && (
              <Button
                variant='outline'
                size='sm'
                onClick={() =>
                  refreshToken(undefined, {
                    onSuccess: () => {
                      toast({
                        title: "Refreshed",
                        description:
                          "Access token refreshed successfully.",
                      });
                      refetchStatus();
                      refetchConfig();
                    },
                    onError: (err) => {
                      toast({
                        title: "Refresh failed",
                        description: String(err),
                        variant: "destructive",
                      });
                    },
                  })
                }
                disabled={refreshing}
                className='sm:ml-auto'>
                {refreshing ?
                  <>
                    <RefreshCw className='mr-2 h-4 w-4 animate-spin' />{" "}
                    Refreshing...
                  </>
                : <>
                    <RefreshCw className='mr-2 h-4 w-4' /> Refresh Token
                  </>
                }
              </Button>
            )}
        </CardContent>
      </Card>

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-3'>
        {/* Left: credentials form */}
        <div className='space-y-6 lg:col-span-2'>
          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-ali-soft text-ali-text'>
                  <KeyRound className='h-4 w-4' aria-hidden='true' />
                </span>
                AliExpress Credentials
              </CardTitle>
              <CardDescription>
                Your App Key and App Secret from the AliExpress Open Platform.
                The App Secret is encrypted at rest.
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-4'>
              <form className='space-y-5'>
                <div className='space-y-2'>
                  <Label htmlFor='appKey'>App Key</Label>
                  <Input
                    id='appKey'
                    value={form.appKey}
                    onChange={(e) =>
                      setForm({ ...form, appKey: e.target.value })
                    }
                    placeholder='your_app_key'
                    autoComplete='off'
                    disabled={configPending}
                  />
                </div>

                <div className='space-y-2'>
                  <Label htmlFor='appSecret'>App Secret</Label>
                  <Input
                    id='appSecret'
                    type='password'
                    value={form.appSecret}
                    onChange={(e) =>
                      setForm({ ...form, appSecret: e.target.value })
                    }
                    placeholder={
                      config?.appSecretSet ?
                        "Saved — leave blank to keep it"
                      : "your_app_secret"
                    }
                    autoComplete='off'
                    disabled={configPending}
                  />
                  <p className='flex items-center gap-1.5 text-xs text-muted-foreground'>
                    <Lock className='h-3.5 w-3.5' aria-hidden='true' />
                    Encrypted using AES-256-GCM at rest.
                  </p>
                </div>

                <div className='flex flex-col gap-3 pt-1 sm:flex-row'>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={handleSaveOnly}
                    disabled={saving || !canSave}
                    className='flex-1'>
                    {saving ?
                      <>
                        <RefreshCw className='mr-2 h-4 w-4 animate-spin' />{" "}
                        Saving...
                      </>
                    : <>
                        <ShieldCheck className='mr-2 h-4 w-4' /> Save Credentials
                      </>
                    }
                  </Button>
                  <Button
                    type='button'
                    onClick={handleSaveAndAuthorize}
                    disabled={gettingUrl || !canSave}
                    className='flex-1'>
                    {gettingUrl ?
                      <>
                        <RefreshCw className='mr-2 h-4 w-4 animate-spin' />{" "}
                        Connecting...
                      </>
                    : <>
                        <Link className='mr-2 h-4 w-4' /> Save &amp; Connect to
                        AliExpress
                      </>
                    }
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-info-soft text-info-text'>
                  <Link className='h-4 w-4' aria-hidden='true' />
                </span>
                Test Connection
              </CardTitle>
              <CardDescription>
                Verify your credentials can reach the AliExpress API.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                variant='secondary'
                onClick={handleTest}
                disabled={testing || !config?.appKey}
                className='w-full sm:w-auto'>
                {testing ?
                  <>
                    <RefreshCw className='mr-2 h-4 w-4 animate-spin' />{" "}
                    Testing...
                  </>
                : <>
                    <ShieldCheck className='mr-2 h-4 w-4' /> Test Connection
                  </>
                }
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right: how to connect + config */}
        <div className='space-y-6'>
          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-success-soft text-success-text'>
                  <ListChecks className='h-4 w-4' aria-hidden='true' />
                </span>
                How to Connect
              </CardTitle>
              <CardDescription>
                Follow these steps to authorize AutoDrop with AliExpress.
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-4'>
              <ol className='space-y-3'>
                {[
                  "Enter your App Key and App Secret from the AliExpress Open Platform console.",
                  'Click "Save & Connect to AliExpress" to store them and authorize.',
                  "Log in and approve access on AliExpress.",
                  "You will return here automatically and the status turns green.",
                ].map((step, index) => (
                  <li key={step} className='flex gap-3'>
                    <span
                      className='mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-text'
                      aria-hidden='true'>
                      {index + 1}
                    </span>
                    <span className='text-sm leading-5 text-muted-foreground'>
                      {step}
                    </span>
                  </li>
                ))}
              </ol>

              <div className='rounded-lg border border-border bg-surface-secondary p-3'>
                <p className='mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                  Callback URL
                </p>
                <p className='break-all font-mono text-xs text-foreground'>
                  {redirectUri}
                </p>
                <p className='mt-1.5 text-[11px] leading-4 text-muted-foreground'>
                  This exact URL must be saved as the Callback URL in your
                  AliExpress app console.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-7 w-7 items-center justify-center rounded-md bg-surface-secondary text-muted-foreground'>
                  <Database className='h-4 w-4' aria-hidden='true' />
                </span>
                Current Config
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-0'>
              {configPending ?
                <div className='flex h-24 items-center justify-center text-sm text-muted-foreground'>
                  Loading...
                </div>
              : config ?
                <>
                  <ConfigRow label='App Key' value={config.appKey ?? "—"} />
                  <ConfigRow
                    label='App Secret'
                    value={config.appSecretSet ? "••••••••" : "—"}
                  />
                  <ConfigRow
                    label='Access Token'
                    value={config.accessTokenSet ? "••••••••" : "—"}
                  />
                  <ConfigRow
                    label='Refresh Token'
                    value={config.refreshTokenSet ? "••••••••" : "—"}
                  />
                  <ConfigRow
                    label='Authorized'
                    value={config.isAuthorized ? "Yes" : "No"}
                  />
                  <ConfigRow label='API Status' value={config.apiStatus ?? "—"} />
                  <ConfigRow
                    label='Connection State'
                    value={status?.state ?? "unknown"}
                  />
                  {status?.tokenExpiresAt && (
                    <ConfigRow
                      label='Access Token Expires'
                      value={new Date(status.tokenExpiresAt).toLocaleString()}
                    />
                  )}
                  {status?.refreshExpiresAt && (
                    <ConfigRow
                      label='Refresh Token Expires'
                      value={new Date(status.refreshExpiresAt).toLocaleString()}
                    />
                  )}
                  {status?.lastSuccessfulRequest && (
                    <ConfigRow
                      label='Last Successful Request'
                      value={new Date(
                        status.lastSuccessfulRequest,
                      ).toLocaleString()}
                    />
                  )}
                </>
              : <p className='text-sm text-muted-foreground'>
                  No configuration found.
                </p>
              }
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className='flex items-start justify-between gap-3 border-b border-border/70 py-2 text-xs last:border-b-0'>
      <span className='text-muted-foreground'>{label}</span>
      <span className='max-w-[60%] break-all text-right font-mono text-foreground'>
        {value}
      </span>
    </div>
  );
}

function extractErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "response" in error) {
    const resp = (error as any).response?.data;
    return resp?.error ?? resp?.message ?? String(error);
  }
  return String(error ?? "An error occurred");
}
