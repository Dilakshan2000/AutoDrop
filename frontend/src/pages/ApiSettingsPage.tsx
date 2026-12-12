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
import { Separator } from "@/components/ui/separator";
import {
  ShieldCheck,
  AlertTriangle,
  Link,
  ExternalLink,
  RefreshCw,
} from "lucide-react";

export function ApiSettingsPage() {
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: config, isPending: configPending, refetch: refetchConfig } = useApiConfig();
  const { mutate: saveConfig, isPending: saving } = useSaveApiConfig();
  const { mutate: testConnection, isPending: testing } = useTestApiConnection();
  const { mutate: getAuthorizeUrl, isPending: gettingUrl } = useAliExpressAuthorizeUrl();

  const [form, setForm] = React.useState({
    appKey: config?.appKey ?? "",
    appSecret: "",
    accessToken: "",
    refreshToken: "",
  });
  const [authorizeUrl, setAuthorizeUrl] = React.useState<string | null>(null);

  // The backend returns the authoritative redirect URI. Fall back to the API
  // base (which already ends in /api) rather than the frontend origin.
  const redirectUri =
    (config as any)?.redirectUri ??
    `${API_BASE}/auth/aliexpress/callback`;

  // Keep the form in sync once the saved config loads.
  React.useEffect(() => {
    if (config?.appKey) {
      setForm((prev) => ({ ...prev, appKey: prev.appKey || config.appKey || "" }));
    }
  }, [config?.appKey]);

  // Handle the OAuth callback redirect (?connected=1 / ?connect_error=...).
  React.useEffect(() => {
    const connected = searchParams.get("connected");
    const err = searchParams.get("connect_error");
    if (!connected && !err) return;

    if (connected) {
      toast({ title: "Connected", description: "AliExpress authorization completed." });
      refetchConfig();
    } else if (err) {
      toast({ title: "Connection failed", description: err, variant: "destructive" });
    }

    const next = new URLSearchParams(searchParams);
    next.delete("connected");
    next.delete("connect_error");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveConfig(
      {
        appKey: form.appKey,
        appSecret: form.appSecret,
        accessToken: form.accessToken || undefined,
        refreshToken: form.refreshToken || undefined,
      },
      {
        onSuccess: (data) => {
          toast({ title: "Saved", description: "API configuration saved successfully." });
          setForm((prev) => ({ ...prev, appKey: data.appKey ?? prev.appKey }));
        },
        onError: (err) => {
          toast({ title: "Save failed", description: extractErrorMessage(err), variant: "destructive" });
        },
      }
    );
  };

  const handleTest = () => {
    testConnection(undefined, {
      onSuccess: () => {
        toast({ title: "Connection successful", description: "AliExpress API is reachable." });
      },
      onError: (err) => {
        toast({ title: "Connection failed", description: extractErrorMessage(err), variant: "destructive" });
      },
    });
  };

  const handleGetAuthUrl = () => {
    if (!form.appKey) {
      toast({ title: "App Key required", description: "Enter your App Key first.", variant: "destructive" });
      return;
    }
    getAuthorizeUrl({ appKey: form.appKey }, {
      onSuccess: (data) => {
        setAuthorizeUrl(data.authorizeUrl);
        window.open(data.authorizeUrl, "_blank");
      },
      onError: (err) => {
        toast({ title: "Auth URL failed", description: extractErrorMessage(err), variant: "destructive" });
      },
    });
  };

  const isAuthorized = config?.isAuthorized;
  const apiStatus = config?.apiStatus;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">API Settings</h1>
          <p className="text-muted-foreground">
            Configure your AliExpress Open Platform credentials to search and import products.
          </p>
        </div>
      </div>

      {/* Status banner */}
      <Card className={`border-l-4 ${isAuthorized ? "border-green-500" : "border-amber-500"}`}>
        <CardContent className="flex items-center gap-3">
          {isAuthorized ? (
            <ShieldCheck className="h-5 w-5 text-green-600" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          )}
          <div>
            <p className="font-medium text-foreground">
              {isAuthorized ? "API Connected" : "API Not Configured"}
            </p>
            <p className="text-xs text-muted-foreground">
              Status: {apiStatus ?? "CONFIGURED"} • {config?.appKey ? "App Key set" : "No App Key"}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: credentials form */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">AliExpress Credentials</CardTitle>
              <CardDescription>
                Your App Key and App Secret from the AliExpress Open Platform. The App Secret is encrypted at rest.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleSave} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="appKey">App Key</Label>
                  <div className="relative">
                    <Input
                      id="appKey"
                      value={form.appKey}
                      onChange={(e) => setForm({ ...form, appKey: e.target.value })}
                      placeholder="your_app_key"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="absolute right-2 top-1/2 -translate-y-1/2"
                      onClick={handleGetAuthUrl}
                      disabled={gettingUrl || !form.appKey}
                    >
                      {gettingUrl ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Get your App Key from the AliExpress Open Platform developer dashboard.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="appSecret">App Secret</Label>
                  <Input
                    id="appSecret"
                    type="password"
                    value={form.appSecret}
                    onChange={(e) => setForm({ ...form, appSecret: e.target.value })}
                    placeholder="••••••••"
                  />
                  <p className="text-xs text-muted-foreground">Encrypted using AES-256-GCM at rest.</p>
                </div>

                <Separator />
                <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  OAuth Tokens (Optional)
                </h3>
                <p className="text-xs text-muted-foreground mb-3">
                  Leave blank to let the Authorization button save them automatically, or paste tokens
                  obtained from the AliExpress API test tool.
                </p>

                <div className="space-y-2">
                  <Label htmlFor="accessToken">Access Token</Label>
                  <Input
                    id="accessToken"
                    type="password"
                    value={form.accessToken}
                    onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                    placeholder="••••••••"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="refreshToken">Refresh Token</Label>
                  <Input
                    id="refreshToken"
                    type="password"
                    value={form.refreshToken}
                    onChange={(e) => setForm({ ...form, refreshToken: e.target.value })}
                    placeholder="••••••••"
                  />
                </div>

                <Button type="submit" disabled={saving || !form.appKey || !form.appSecret} className="w-full">
                  {saving ? "Saving..." : "Save Configuration"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">Test Connection</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-4">
                Verify your credentials can reach the AliExpress API.
              </p>
              <Button
                onClick={handleTest}
                disabled={testing || !config?.appKey}
                className="w-full"
              >
                {testing ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Testing...</> : (
                  <><ShieldCheck className="h-4 w-4 mr-2" /> Test Connection</>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right: OAuth info */}
        <div className="lg:col-span-1 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">OAuth Setup</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Authorize your app with AliExpress to obtain an access token.
              </p>
              <Button
                onClick={handleGetAuthUrl}
                disabled={gettingUrl || !form.appKey}
                className="w-full"
              >
                {gettingUrl ? <><RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Getting URL...</> : (
                  <><Link className="h-4 w-4 mr-2" /> Authorize with AliExpress</>
                )}
              </Button>
              {authorizeUrl && (
                <div className="p-3 rounded bg-muted border border-input text-xs break-all">
                  <p className="font-medium mb-1">Authorize URL:</p>
                  <a href={authorizeUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                    Open authorization page
                  </a>
                </div>
              )}
              <div className="bg-muted/50 rounded border p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Callback URL</p>
                <p className="text-xs break-all font-mono text-foreground">{redirectUri}</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Must match the Callback URL you registered on the AliExpress app. AliExpress requires a
                  public HTTPS URL, so for local testing use a tunnel (e.g. ngrok) and set the same URL in
                  your backend <code>.env</code> as <code>ALIEXPRESS_REDIRECT_URI</code>.
                </p>
              </div>
              <div className="bg-card/50 rounded border p-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Steps:</p>
                <ol className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
                  <li>Save your App Key &amp; App Secret</li>
                  <li>Click "Authorize with AliExpress"</li>
                  <li>Log in and grant permissions</li>
                  <li>You are redirected back here and tokens are saved automatically</li>
                </ol>
                <p className="text-[11px] text-muted-foreground mt-2">
                  Alternative: get an access token from the AliExpress API test tool, then paste it in the
                  Access Token field above and save.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">Current Config</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {configPending ? (
                <div className="h-24 flex items-center justify-center text-muted-foreground">Loading...</div>
              ) : config ? (
                <>
                  <ConfigRow label="App Key" value={config.appKey ?? "—"} />
                  <ConfigRow label="App Secret" value={config.appSecretSet ? "••••••••" : "—"} />
                  <ConfigRow label="Access Token" value={config.accessTokenSet ? "••••••••" : "—"} />
                  <ConfigRow label="Refresh Token" value={config.refreshTokenSet ? "••••••••" : "—"} />
                  <ConfigRow label="Authorized" value={config.isAuthorized ? "Yes" : "No"} />
                  <ConfigRow label="API Status" value={config.apiStatus ?? "—"} />
                  {config.tokenExpiresAt && (
                    <ConfigRow label="Token Expires" value={new Date(config.tokenExpiresAt).toLocaleDateString()} />
                  )}
                </>
              ) : (
                <p className="text-xs text-muted-foreground">No configuration found.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-xs border-b pb-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono text-foreground">{value}</span>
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