"use client";

import { useMemo, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Card } from "../../components/ui/card";
import { Badge } from "../../components/ui/badge";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Link2,
  Loader2,
  Lock,
  Network,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  User,
} from "lucide-react";
import { SiPostgresql, SiMysql, SiSnowflake } from "react-icons/si";
import { useRouter } from "next/navigation";
import { authClient } from "@/src/components/landing/auth";
import {
  checkExistingConnectionAction,
  connectAndInitializeDatabase,
  type ExistingConnectionSummary,
  type OnboardingStepStatus,
} from "@/src/actions/onboarding";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import {
  buildDatabaseUri,
  buildRedactedPreview,
  getDefaultPort,
  parseDatabaseUri,
  type SqlFormProvider,
  type SslModeOption,
} from "@/src/lib/security/uri-builder";
import { ActionTooltip, InfoTip } from "@/src/components/ui/info-tip";

type InputMode = "credentials" | "uri";

function detectEnvironmentClient(uriOrHost: string): "local" | "cloud" | null {
  const trimmed = uriOrHost.trim();
  if (!trimmed) return null;
  if (
    /localhost|127\.0\.0\.1|host\.docker\.internal|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[0-1])\.|\.local\b/i.test(
      trimmed
    )
  ) {
    return "local";
  }
  return "cloud";
}

export default function ConnectPage() {
  const router = useRouter();
  const { data: session } = authClient.useSession();

  const [selectedDB, setSelectedDB] = useState<SqlFormProvider>("postgresql");
  const [inputMode, setInputMode] = useState<InputMode>("credentials");
  const [connName, setConnName] = useState("");

  // Structured credentials fields (Host, Port, Database, Username, Password, SSL Mode)
  const [host, setHost] = useState("");
  const [port, setPort] = useState("5432");
  const [database, setDatabase] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sslMode, setSslMode] = useState<SslModeOption>("auto");
  const [warehouse, setWarehouse] = useState("");
  const [sfSchema, setSfSchema] = useState("PUBLIC");

  // Direct URI field
  const [connString, setConnString] = useState("");

  // Options
  const [autoEnrichAi, setAutoEnrichAi] = useState(true);

  // Optional custom Neo4j Graph DB
  const [showCustomNeo4j, setShowCustomNeo4j] = useState(false);
  const [neo4jUri, setNeo4jUri] = useState("");
  const [neo4jUser, setNeo4jUser] = useState("");
  const [neo4jPassword, setNeo4jPassword] = useState("");
  const [showNeoPassword, setShowNeoPassword] = useState(false);
  const [neo4jDatabase, setNeo4jDatabase] = useState("");

  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<OnboardingStepStatus[]>([]);
  const [connectedId, setConnectedId] = useState<string | null>(null);

  // Already-scanned duplicate detection modal state
  const [existingMatch, setExistingMatch] = useState<ExistingConnectionSummary | null>(null);
  const [pendingUri, setPendingUri] = useState<string | null>(null);

  const detectedEnv = useMemo(() => {
    const target = inputMode === "credentials" ? host : connString;
    return detectEnvironmentClient(target);
  }, [inputMode, host, connString]);

  const previewUri = useMemo(() => {
    if (inputMode !== "credentials") return "";
    if (!host && !database && !username) return "";
    return buildRedactedPreview({
      provider: selectedDB,
      host,
      port,
      database,
      username,
      password,
      sslMode,
      warehouse,
      schema: sfSchema,
    });
  }, [inputMode, selectedDB, host, port, database, username, password, sslMode, warehouse, sfSchema]);

  const databases: Array<{
    id: SqlFormProvider;
    name: string;
    hint: string;
    icon: typeof SiPostgresql;
    color: string;
    hostExample: string;
    userExample: string;
    dbExample: string;
    uriExample: string;
  }> = [
    {
      id: "postgresql",
      name: "PostgreSQL",
      hint: "Localhost, Docker, Neon, Supabase, RDS",
      icon: SiPostgresql,
      color: "text-[#336791]",
      hostExample: "localhost or ep-cool-sky.aws.neon.tech",
      userExample: "postgres",
      dbExample: "ecommerce_db",
      uriExample: "postgresql://postgres:your_password@localhost:5432/ecommerce_db",
    },
    {
      id: "mysql",
      name: "MySQL",
      hint: "Localhost, Docker, PlanetScale, RDS",
      icon: SiMysql,
      color: "text-[#00758F]",
      hostExample: "localhost or db.example.com",
      userExample: "root",
      dbExample: "shop_db",
      uriExample: "mysql://root:your_password@localhost:3306/shop_db",
    },
    {
      id: "snowflake",
      name: "Snowflake",
      hint: "Cloud Data Warehouse",
      icon: SiSnowflake,
      color: "text-[#29B5E8]",
      hostExample: "orgname-account.snowflakecomputing.com",
      userExample: "analytics_user",
      dbExample: "PROD_DW",
      uriExample: "snowflake://analytics_user:your_password@org-acct.snowflakecomputing.com/PROD_DW/PUBLIC?warehouse=COMPUTE_WH",
    },
  ];

  const activeMeta = databases.find((d) => d.id === selectedDB) ?? databases[0];

  const handleSelectDB = (provider: SqlFormProvider) => {
    setSelectedDB(provider);
    setPort(getDefaultPort(provider));
    setError(null);
  };

  const handleSwitchMode = (nextMode: InputMode) => {
    if (nextMode === inputMode) return;
    if (nextMode === "credentials" && connString.trim()) {
      const parsed = parseDatabaseUri(connString);
      if (parsed) {
        if (parsed.provider) setSelectedDB(parsed.provider);
        if (parsed.host) setHost(parsed.host);
        if (parsed.port) setPort(String(parsed.port));
        if (parsed.database) setDatabase(parsed.database);
        if (parsed.username) setUsername(parsed.username);
        if (parsed.password) setPassword(parsed.password);
        if (parsed.sslMode) setSslMode(parsed.sslMode);
        if (parsed.warehouse) setWarehouse(parsed.warehouse);
        if (parsed.schema) setSfSchema(parsed.schema);
      }
    } else if (nextMode === "uri" && host.trim() && database.trim() && username.trim()) {
      try {
        setConnString(
          buildDatabaseUri({
            provider: selectedDB,
            host,
            port,
            database,
            username,
            password,
            sslMode,
            warehouse,
            schema: sfSchema,
          })
        );
      } catch {
        // leave URI as-is
      }
    }
    setInputMode(nextMode);
    setError(null);
  };

  const canSubmit =
    Boolean(session?.user?.id) &&
    !isConnecting &&
    (inputMode === "uri"
      ? Boolean(connString.trim())
      : Boolean(host.trim() && database.trim() && username.trim()));

  const runConnectPipeline = async (
    finalUri: string,
    syncMode?: "refresh" | "rescan"
  ) => {
    setExistingMatch(null);
    setPendingUri(null);
    setIsConnecting(true);
    setError(null);
    setSteps([]);
    setConnectedId(null);

    try {
      const res = await connectAndInitializeDatabase({
        name:
          connName.trim() ||
          `${activeMeta.name} — ${database.trim() || detectedEnv || "Source"}`,
        uri: finalUri,
        provider: selectedDB,
        autoEnrichAi: syncMode === "rescan" ? true : autoEnrichAi,
        syncMode,
        customNeo4j:
          showCustomNeo4j && neo4jUri.trim()
            ? {
                uri: neo4jUri.trim(),
                user: neo4jUser.trim() || "neo4j",
                password: neo4jPassword,
                database: neo4jDatabase.trim() || undefined,
              }
            : null,
      });

      setSteps(res.steps);

      if (!res.success) {
        setError(res.error);
        setIsConnecting(false);
        return;
      }

      try {
        localStorage.setItem("last_connection_id", res.connectionId);
        window.dispatchEvent(new CustomEvent("datalens:connections-updated"));
      } catch {
        // ignore
      }
      setConnectedId(res.connectionId);
      setIsConnecting(false);

      const hasWarnings = res.steps.some((s) => s.status === "warning");
      if (!hasWarnings) {
        router.push(`/dashboard/tables/${encodeURIComponent(res.connectionId)}`);
      }
    } catch {
      setError("A critical error occurred while connecting the database.");
      setIsConnecting(false);
    }
  };

  const handleConnect = async () => {
    if (!session?.user?.id) {
      setError("No active session found. Please sign in first.");
      return;
    }

    let finalUri = connString.trim();
    if (inputMode === "credentials") {
      try {
        finalUri = buildDatabaseUri({
          provider: selectedDB,
          host,
          port,
          database,
          username,
          password,
          sslMode,
          warehouse,
          schema: sfSchema,
        });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Invalid connection details.");
        return;
      }
    }

    setIsConnecting(true);
    setError(null);

    try {
      const check = await checkExistingConnectionAction(finalUri);
      if (check.exists) {
        setIsConnecting(false);
        setPendingUri(finalUri);
        setExistingMatch(check.connection);
        return;
      }
    } catch {
      // Proceed with normal connect if duplicate check fails unexpectedly
    }

    await runConnectPipeline(finalUri);
  };

  const handleContinueExisting = () => {
    if (!existingMatch) return;
    const id = existingMatch.id;
    try {
      localStorage.setItem("last_connection_id", id);
    } catch {
      // ignore
    }
    setExistingMatch(null);
    setPendingUri(null);
    router.push(`/dashboard`);
  };

  return (
    <div className="max-w-4xl mx-auto py-12 px-6">
      <div className="text-center mb-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold mb-4">
          <ShieldCheck className="w-3.5 h-3.5" /> Hybrid Local &amp; Cloud · Zero-Row Privacy
        </div>
        <h1 className="text-3xl font-bold tracking-tight mb-2">Connect Any SQL Database</h1>
        <p className="text-muted-foreground max-w-xl mx-auto text-sm">
          Enter your host, database, username, and password — or paste a connection URI. Special characters in passwords are encoded automatically.
        </p>
      </div>

      {/* Database Type Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
        {databases.map((db) => {
          const Icon = db.icon;
          const isSelected = selectedDB === db.id;

          return (
            <Card
              key={db.id}
              className={`relative p-5 cursor-pointer border-2 transition-all hover:shadow-md ${
                isSelected ? "border-primary bg-primary/5" : "border-border"
              }`}
              onClick={() => handleSelectDB(db.id)}
            >
              {isSelected && (
                <CheckCircle2 className="absolute top-3 right-3 w-5 h-5 text-primary" />
              )}
              <div className="flex flex-col items-center text-center gap-2">
                <Icon className={`w-10 h-10 ${db.color}`} />
                <span className="font-semibold text-base">{db.name}</span>
                <span className="text-[11px] text-muted-foreground">{db.hint}</span>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="max-w-2xl mx-auto space-y-5">
        {/* Connection Name + Environment Badge */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Database className="w-4 h-4 text-muted-foreground" />
              Connection Name
            </label>
            {detectedEnv && (
              <Badge
                className={
                  detectedEnv === "local"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-[10px]"
                    : "bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-[10px]"
                }
              >
                {detectedEnv === "local" ? (
                  <>
                    <Laptop className="w-3 h-3 mr-1" /> Local DB (SSL auto-off)
                  </>
                ) : (
                  <>
                    <Cloud className="w-3 h-3 mr-1" /> Cloud DB (SSL auto-on)
                  </>
                )}
              </Badge>
            )}
          </div>
          <Input
            placeholder={`e.g. My Local ${activeMeta.name} DB`}
            value={connName}
            onChange={(e) => setConnName(e.target.value)}
            className="h-10"
          />
        </div>

        {/* Input Mode Switch */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-muted/60 border border-border">
          <ActionTooltip label="Enter host, port, database, username, and password separately (auto-encodes special characters)">
            <button
              type="button"
              onClick={() => handleSwitchMode("credentials")}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                inputMode === "credentials"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" /> Host &amp; Credentials
            </button>
          </ActionTooltip>
          <ActionTooltip label="Paste a full postgresql://, mysql://, or snowflake:// URI directly">
            <button
              type="button"
              onClick={() => handleSwitchMode("uri")}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                inputMode === "uri"
                  ? "bg-background shadow-sm text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Link2 className="w-3.5 h-3.5" /> Paste Connection URI
            </button>
          </ActionTooltip>
        </div>

        {/* Credentials Form */}
        {inputMode === "credentials" ? (
          <div className="space-y-4 p-5 rounded-xl border bg-card/60">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Server className="w-3.5 h-3.5" /> Host / Endpoint *
                </label>
                <Input
                  placeholder={activeMeta.hostExample}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  className="h-10 font-mono text-xs"
                />
              </div>

              {selectedDB !== "snowflake" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground block">
                    Port *
                  </label>
                  <Input
                    placeholder={getDefaultPort(selectedDB)}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="h-10 font-mono text-xs"
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground block">
                    Warehouse
                  </label>
                  <Input
                    placeholder="e.g. COMPUTE_WH"
                    value={warehouse}
                    onChange={(e) => setWarehouse(e.target.value)}
                    className="h-10 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Database className="w-3.5 h-3.5" /> Database Name *
                </label>
                <Input
                  placeholder={`e.g. ${activeMeta.dbExample}`}
                  value={database}
                  onChange={(e) => setDatabase(e.target.value)}
                  className="h-10 font-mono text-xs"
                />
              </div>

              {selectedDB !== "snowflake" ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1.5">
                    SSL Mode
                    <InfoTip label="Auto disables SSL for localhost/LAN databases and enables encrypted TLS for cloud databases like Neon, Supabase, and RDS." />
                  </label>
                  <select
                    value={sslMode}
                    onChange={(e) => setSslMode(e.target.value as SslModeOption)}
                    className="w-full h-10 px-3 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="auto">Auto (Local: Off · Cloud: On)</option>
                    <option value="disable">Disable (Local / Dev)</option>
                    <option value="require">Require (Cloud / Neon / RDS)</option>
                    <option value="verify-full">Verify Full (Strict TLS)</option>
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground block">
                    Schema
                  </label>
                  <Input
                    placeholder="e.g. PUBLIC"
                    value={sfSchema}
                    onChange={(e) => setSfSchema(e.target.value)}
                    className="h-10 font-mono text-xs"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <User className="w-3.5 h-3.5" /> Username *
                </label>
                <Input
                  autoComplete="off"
                  placeholder={`e.g. ${activeMeta.userExample}`}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-10 font-mono text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Lock className="w-3.5 h-3.5" /> Password
                </label>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="e.g. s3cr3t@P#ss! (special chars OK)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-10 font-mono text-xs pr-10"
                  />
                  <ActionTooltip label={showPassword ? "Hide password" : "Reveal password"}>
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </ActionTooltip>
                </div>
              </div>
            </div>

            {previewUri && (
              <div className="p-2.5 rounded-lg bg-muted/40 border border-border/60 text-[11px] font-mono text-muted-foreground break-all">
                <span className="uppercase text-[9px] font-bold tracking-wider mr-2 text-primary">
                  Preview:
                </span>
                {previewUri}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2 p-5 rounded-xl border bg-card/60">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Link2 className="w-3.5 h-3.5" /> {activeMeta.name} Connection URI *
            </label>
            <Input
              placeholder={activeMeta.uriExample}
              value={connString}
              onChange={(e) => setConnString(e.target.value)}
              className="h-11 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Tip: If your password contains <code>@</code>, <code>#</code>, or <code>/</code>, switch to <strong>Host &amp; Credentials</strong> to auto-encode it safely.
            </p>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground px-1">
          Encrypted at rest with AES-256-GCM. Passwords and row-level data are never exposed to the browser or AI providers.
        </p>

        {/* Optional Custom Neo4j Graph DB */}
        <div className="border rounded-xl overflow-hidden bg-card/50">
          <button
            type="button"
            onClick={() => setShowCustomNeo4j((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-muted/30 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-primary shrink-0" />
              <div>
                <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                  Custom Neo4j Graph Database (Optional)
                  <InfoTip label="Optional BYO-Graph: if left empty, DataLens automatically creates an isolated graph database or namespace for this connection." />
                </span>
                <p className="text-[11px] text-muted-foreground">
                  Leave blank — DataLens will automatically provision an isolated Neo4j graph for this database.
                </p>
              </div>
            </div>
            {showCustomNeo4j ? (
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            )}
          </button>

          {showCustomNeo4j && (
            <div className="px-4 pb-4 pt-3 border-t space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  Neo4j Connection URI
                </label>
                <Input
                  placeholder="e.g. neo4j+s://a1b2c3d4.databases.neo4j.io or bolt://localhost:7687"
                  value={neo4jUri}
                  onChange={(e) => setNeo4jUri(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Neo4j Username
                  </label>
                  <Input
                    autoComplete="off"
                    placeholder="e.g. neo4j"
                    value={neo4jUser}
                    onChange={(e) => setNeo4jUser(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Neo4j Password
                  </label>
                  <div className="relative">
                    <Input
                      type={showNeoPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="e.g. neo4j_password"
                      value={neo4jPassword}
                      onChange={(e) => setNeo4jPassword(e.target.value)}
                      className="h-9 font-mono text-xs pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNeoPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label={showNeoPassword ? "Hide Neo4j password" : "Show Neo4j password"}
                    >
                      {showNeoPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Database (Optional)
                  </label>
                  <Input
                    placeholder="e.g. neo4j"
                    value={neo4jDatabase}
                    onChange={(e) => setNeo4jDatabase(e.target.value)}
                    className="h-9 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Automatic AI Enrichment Toggle */}
        <label className="flex items-start gap-3 p-3.5 rounded-xl border bg-muted/20 cursor-pointer">
          <input
            type="checkbox"
            checked={autoEnrichAi}
            onChange={(e) => setAutoEnrichAi(e.target.checked)}
            className="mt-1"
          />
          <div className="text-xs">
            <span className="font-semibold">
              Automatically build AI Data Dictionary &amp; Vector Index
            </span>
            <p className="text-muted-foreground mt-0.5">
              Runs metadata-only enrichment (zero raw row values sent to AI) and indexes everything for Hybrid RAG Chat &amp; Text-to-SQL immediately.
            </p>
          </div>
        </label>

        {error && (
          <div className="p-3 text-xs bg-destructive/10 border border-destructive/20 text-destructive rounded-lg flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {steps.length > 0 && (
          <div className="border rounded-xl p-4 bg-card space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Initialization Summary
            </p>
            {steps.map((s) => (
              <div key={s.step} className="flex items-start gap-2 text-xs">
                {s.status === "ok" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : s.status === "warning" ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                ) : s.status === "error" ? (
                  <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
                ) : (
                  <span className="w-4 h-4 shrink-0 text-center text-muted-foreground">—</span>
                )}
                <div>
                  <span className="font-semibold uppercase text-[10px] mr-1.5">{s.step}:</span>
                  <span className="text-muted-foreground">{s.detail}</span>
                </div>
              </div>
            ))}
            {connectedId && (
              <Button
                className="w-full mt-3"
                onClick={() =>
                  router.push(`/dashboard/tables/${encodeURIComponent(connectedId)}`)
                }
              >
                Open Connected Workspace <ArrowRight className="ml-2 w-4 h-4" />
              </Button>
            )}
          </div>
        )}

        <ActionTooltip
          label="Validates connection, scans metadata only (zero rows), stores encrypted credentials, builds graph & quality report, and optionally enriches AI docs."
        >
          <Button
            className="w-full h-12 text-base font-medium"
            disabled={!canSubmit}
            onClick={handleConnect}
          >
            {isConnecting ? (
              <>
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Scanning &amp; Building Intelligence...
              </>
            ) : (
              <>
                Connect &amp; Build Intelligence <ArrowRight className="ml-2 w-5 h-5" />
              </>
            )}
          </Button>
        </ActionTooltip>
        {!session && (
          <p className="text-xs text-center text-destructive">
            You must be signed in to save connections.
          </p>
        )}
      </div>

      {/* Already-Scanned Database Popup */}
      <Dialog
        open={Boolean(existingMatch)}
        onOpenChange={(open) => {
          if (!open) {
            setExistingMatch(null);
            setPendingUri(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Database className="w-4 h-4 text-primary" />
              Database Already Scanned
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed pt-1">
              This database is already connected in your account. Choose whether to continue to your existing workspace, run a quick metadata refresh, or perform a full rescan.
            </DialogDescription>
          </DialogHeader>

          {existingMatch && (
            <div className="rounded-xl border border-border/70 bg-muted/40 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground truncate">
                  {existingMatch.name}
                </span>
                <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-md bg-background border border-border/60 text-muted-foreground shrink-0">
                  {existingMatch.provider} · {existingMatch.environment}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                <span>{existingMatch.tableCount} tables/views</span>
                <span>Snapshot v{existingMatch.latestScanVersion}</span>
                <span>
                  {existingMatch.lastScannedAt
                    ? `Scanned ${new Date(existingMatch.lastScannedAt).toLocaleDateString()}`
                    : "Previously connected"}
                </span>
              </div>
            </div>
          )}

          <div className="space-y-1.5 text-[11px] text-muted-foreground px-0.5">
            <p><span className="font-medium text-foreground">Continue</span> — open immediately using existing metadata and docs.</p>
            <p><span className="font-medium text-foreground">Refresh</span> — sync schema changes, graph, quality, and vector index (keeps existing AI docs).</p>
            <p><span className="font-medium text-foreground">Rescan</span> — full rescan including AI Data Dictionary regeneration (preserves approved edits).</p>
          </div>

          <DialogFooter className="flex-col sm:flex-row gap-2 pt-2">
            <ActionTooltip label="Quick sync: updates schema, graph, quality & index without regenerating AI docs">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-lg"
                onClick={() => pendingUri && runConnectPipeline(pendingUri, "refresh")}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </Button>
            </ActionTooltip>

            <ActionTooltip label="Full rescan: updates schema, graph, quality, AI docs & index">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 rounded-lg"
                onClick={() => pendingUri && runConnectPipeline(pendingUri, "rescan")}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Rescan
              </Button>
            </ActionTooltip>

            <ActionTooltip label="Jump directly to the existing workspace with zero waiting">
              <Button
                type="button"
                size="sm"
                className="gap-1.5 rounded-lg"
                onClick={handleContinueExisting}
              >
                Continue
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
