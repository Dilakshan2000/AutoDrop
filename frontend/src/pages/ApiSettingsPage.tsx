"use client";

import * as React from "react";
import { useSearchParams } from "react-router-dom";
import {
  useApiConfig,
  useSaveApiConfig,
  useTestApiConnection,
  useAliExpressAuthorizeUrl,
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
import { ShieldCheck, AlertTriangle, Link, RefreshCw } from "lucide-react";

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

  const [form, setForm] = React.useState({
    appKey: "",
    appSecret: "",
  });
  const [formInitialized, setFormInitialized] = React.useState(false);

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

    if (connected) {
      toast({
        title: "Connected",
        description: "AliExpress authorization completed.",
      });
      refetchConfig();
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

  const authorize = async (appKey: string) => {
    getAuthorizeUrl(
      { appKey },
      {
        onSuccess: (data) => {
          // Same-tab redirect: popup blockers can't stop it, and AliExpress
          // sends the user back to /settings after approval.
          window.location.href = data.authorizeUrl;
        },
        onError: (err) => {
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

  const isAuthorized = config?.isAuthorized;
  const apiStatus = config?.apiStatus;

  return (
    <div className='space-y-6'>
      <div className='flex flex-col md:flex-row md:items-center md:justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold text-foreground'>API Settings</h1>
          <p className='text-muted-foreground'>
            Configure your AliExpress Open Platform credentials to search and
            import products.
          </p>
        </div>
      </div>

      {/* Status banner */}
      <Card
        className={`border-l-4 ${isAuthorized ? "border-green-500" : "border-amber-500"}`}>
        <CardContent className='flex items-center gap-3'>
          {isAuthorized ?
            <ShieldCheck className='h-5 w-5 text-green-600' />
          : <AlertTriangle className='h-5 w-5 text-amber-600' />}
          <div>
            <p className='font-medium text-foreground'>
              {isAuthorized ? "API Connected" : "API Not Configured"}
            </p>
            <p className='text-xs text-muted-foreground'>
              Status: {apiStatus ?? "CONFIGURED"} •{" "}
              {config?.appKey ? "App Key set" : "No App Key"}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className='grid grid-cols-1 lg:grid-cols-3 gap-6'>
        {/* Left: credentials form */}
        <div className='lg:col-span-2 space-y-6'>
          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>
                AliExpress Credentials
              </CardTitle>
              <CardDescription>
                Your App Key and App Secret from the AliExpress Open Platform.
                The App Secret is encrypted at rest.
              </CardDescription>
            </CardHeader>
            <CardContent className='space-y-4'>
              <form className='space-y-4'>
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
                      config?.appSecretSet
                        ? "Saved — leave blank to keep it"
                      : "your_app_secret"
                    }
                    autoComplete='off'
                    disabled={configPending}
                  />
                  <p className='text-xs text-muted-foreground'>
                    Encrypted using AES-256-GCM at rest.
                  </p>
                </div>

                <div className='flex gap-3 pt-2'>
                  <Button
                    type='button'
                    onClick={handleSaveOnly}
                    disabled={saving || configPending || !form.appKey || (!form.appSecret && !config?.appSecretSet)}
                    className='flex-1'>
                    {saving ?
                      <>
                        <RefreshCw className='h-4 w-4 mr-2 animate-spin' />{" "}
                        Saving...
                      </>
                    : <>
                        <ShieldCheck className='h-4 w-4 mr-2' /> Save Credentials
                      </>
                    }
                  </Button>
                  <Button
                    type='button'
                    onClick={handleSaveAndAuthorize}
                    disabled={gettingUrl || configPending || !form.appKey || (!form.appSecret && !config?.appSecretSet)}
                    className='flex-1'>
                    {gettingUrl ?
                      <>
                        <RefreshCw className='h-4 w-4 mr-2 animate-spin' />{" "}
                        Connecting...
                      </>
                    : <>
                        <Link className='h-4 w-4 mr-2' /> Save &amp; Connect to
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
              <CardTitle className='text-sm font-medium'>
                Test Connection
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className='text-sm text-muted-foreground mb-4'>
                Verify your credentials can reach the AliExpress API.
              </p>
              <Button
                onClick={handleTest}
                disabled={testing || !config?.appKey}
                className='w-full'>
                {testing ?
                  <>
                    <RefreshCw className='h-4 w-4 mr-2 animate-spin' />{" "}
                    Testing...
                  </>
                : <>
                    <ShieldCheck className='h-4 w-4 mr-2' /> Test Connection
                  </>
                }
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right: callback info */}
        <div className='lg:col-span-1 space-y-6'>
          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>
                How to connect
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-4'>
              <ol className='text-xs text-muted-foreground space-y-1 list-decimal list-inside'>
                <li>Enter your App Key and App Secret</li>
                <li>Click "Save Credentials" to store them securely</li>
                <li>Click "Save &amp; Connect to AliExpress" to authorize</li>
                <li>Log in and approve access on AliExpress</li>
                <li>You return here and the status turns green</li>
              </ol>
              <div className='bg-muted/50 rounded border p-3'>
                <p className='text-xs font-semibold text-muted-foreground uppercase mb-1'>
                  Callback URL
                </p>
                <p className='text-xs break-all font-mono text-foreground'>
                  {redirectUri}
                </p>
                <p className='text-[11px] text-muted-foreground mt-1'>
                  This exact URL must be saved as the Callback URL in your
                  AliExpress app console.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className='text-sm font-medium'>
                Current Config
              </CardTitle>
            </CardHeader>
            <CardContent className='space-y-3'>
              {configPending ?
                <div className='h-24 flex items-center justify-center text-muted-foreground'>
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
                  <ConfigRow
                    label='API Status'
                    value={config.apiStatus ?? "—"}
                  />
                  {config.tokenExpiresAt && (
                    <ConfigRow
                      label='Token Expires'
                      value={new Date(
                        config.tokenExpiresAt,
                      ).toLocaleDateString()}
                    />
                  )}
                </>
              : <p className='text-xs text-muted-foreground'>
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
    <div className='flex justify-between text-xs border-b pb-1'>
      <span className='text-muted-foreground'>{label}</span>
      <span className='font-mono text-foreground'>{value}</span>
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
