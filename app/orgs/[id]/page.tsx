"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ShieldAlert, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import {
  Badge,
  Button,
  Card,
  CardTitle,
  ErrorAlert,
  LoadingRow,
  PageHeader,
  inputClassName,
  labelClassName,
} from "@/components/ui";

type OrgDetail = {
  id: string;
  name: string;
  owner_email: string | null;
  plan_slug: string | null;
  plan_name: string;
  assistant_phone_key: string;
  assistant_phone_display: string | null;
  is_suspended: boolean;
  purchase_blocked: boolean;
  purchase_blocked_at: string | null;
  purchase_block_reason: string | null;
  member_count: number;
  overrides: Record<string, number>;
  posts_by_channel: {
    platform: string;
    used: number;
    override: number | null;
    effective_limit: number;
  }[];
  entitlements: {
    tier: string;
    name: string;
    posts_model: string;
    max_profiles: number;
    max_posts_per_month: number;
    ai_credits: number;
    max_workspaces: number;
    allowed_platforms: string[];
    features: Record<string, boolean>;
  };
  usage: {
    posts_used: number;
    posts_limit: number;
    ai_credits_used: number;
    ai_credits_limit: number;
    profiles_used: number;
    profiles_limit: number;
    workspaces_limit: number;
    plan_tier: string;
    plan_name: string;
    x_api_used_micro: number;
    x_api_budget_micro: number;
  };
  created_at: string | null;
  trial_ends_at: string | null;
  last_activity_at: string | null;
};

type PlanOption = { slug: string; name: string };

const OVERRIDE_METRICS = [
  { key: "posts_per_month", label: "Posts / month" },
  { key: "ai_credits", label: "AI credits / month" },
  { key: "profiles", label: "Connected profiles" },
  { key: "workspaces", label: "Workspaces" },
];

// The trial channel whitelist — mirrors the API (start-trial and the
// entitlement layer). X and the WhatsApp agents are never trial channels.
const TRIAL_CHANNELS = [
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
  { key: "threads", label: "Threads" },
  { key: "tiktok", label: "TikTok" },
  { key: "youtube", label: "YouTube" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "pinterest", label: "Pinterest" },
  { key: "telegram", label: "Telegram" },
  { key: "discord", label: "Discord" },
  { key: "bluesky", label: "Bluesky" },
  { key: "wordpress", label: "WordPress" },
  { key: "google_business", label: "Google Business" },
  { key: "snapchat", label: "Snapchat" },
  { key: "meta", label: "Meta" },
];

function UsageBar({ used, limit, label }: { used: number; limit: number; label: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const over = limit > 0 && used > limit;
  return (
    <div>
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-medium text-gray-500">{label}</span>
        <span className={`tnum font-semibold ${over ? "text-rose-600" : "text-gray-900"}`}>
          {used.toLocaleString()} <span className="font-normal text-gray-400">/ {limit > 0 ? limit.toLocaleString() : "∞"}</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full transition-all ${over ? "bg-rose-500" : pct > 85 ? "bg-amber-500" : "bg-gray-800"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function XApiUsageRow({ usedMicro, budgetMicro }: { usedMicro: number; budgetMicro: number }) {
  const used = usedMicro / 1_000_000;
  const budget = budgetMicro / 1_000_000;
  const pct = budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0;
  const over = budget > 0 && used >= budget;
  const fmt = (v: number) => `$${v.toFixed(2)}`;
  return (
    <div>
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-medium text-gray-500">X API cost</span>
        <span className={`tnum font-semibold ${over ? "text-rose-600" : "text-gray-900"}`}>
          {fmt(used)}{" "}
          <span className="font-normal text-gray-400">
            / {budget > 0 ? fmt(budget) : "no budget"}
          </span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div
          className={`h-full rounded-full transition-all ${over ? "bg-rose-500" : pct > 85 ? "bg-amber-500" : "bg-gray-800"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {over && (
        <p className="mt-1.5 text-xs text-rose-600">
          Cap reached — this org&apos;s X is stopped until the period resets or it buys another unit.
        </p>
      )}
    </div>
  );
}

export default function AdminOrgDetailPage() {
  const params = useParams();
  const orgId = params?.id as string;

  const [org, setOrg] = useState<OrgDetail | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [planSlug, setPlanSlug] = useState("");
  const [assistantKey, setAssistantKey] = useState("primary");
  const [overrideMetric, setOverrideMetric] = useState(OVERRIDE_METRICS[0].key);
  const [overrideValue, setOverrideValue] = useState("");
  const [trialChannels, setTrialChannels] = useState<string[]>(["facebook", "instagram"]);
  const [trialDays, setTrialDays] = useState("14");

  const load = useCallback(() => {
    if (!orgId) return;
    setLoading(true);
    Promise.all([
      apiFetch<OrgDetail>(`/api/admin/orgs/${orgId}`, { forceFresh: true }),
      apiFetch<PlanOption[]>("/api/admin/plans?include_inactive=false"),
    ])
      .then(([orgData, planData]) => {
        setOrg(orgData);
        setPlanSlug(orgData.plan_slug || "");
        setAssistantKey(orgData.assistant_phone_key || "primary");
        setPlans((planData || []).map((p) => ({ slug: p.slug, name: p.name })));
        setError(null);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Couldn't load organization.")
      )
      .finally(() => setLoading(false));
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const mutate = async (fn: () => Promise<unknown>, failure: string) => {
    setSaving(true);
    setError(null);
    try {
      await fn();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : failure);
    } finally {
      setSaving(false);
    }
  };

  const savePlan = () =>
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}`, {
          method: "PATCH",
          body: JSON.stringify({ plan_slug: planSlug || null }),
        }),
      "Couldn't update the plan."
    );

  const saveAssistantKey = () =>
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}`, {
          method: "PATCH",
          body: JSON.stringify({ assistant_phone_key: assistantKey }),
        }),
      "Couldn't update the assistant number."
    );

  const toggleSuspend = () => {
    if (!org) return;
    const action = org.is_suspended ? "unsuspend" : "suspend";
    if (
      !org.is_suspended &&
      !window.confirm(
        `Suspend "${org.name}"? All API access for this workspace will be blocked immediately.`
      )
    ) {
      return;
    }
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}`, {
          method: "PATCH",
          body: JSON.stringify({ is_suspended: !org.is_suspended }),
        }),
      `Couldn't ${action} the workspace.`
    );
  };

  const togglePurchaseBlock = () => {
    if (!org) return;
    if (
      !org.purchase_blocked &&
      !window.confirm(
        `Block purchases for "${org.name}"? Trials, plan changes, and credit packs will be disabled, and the owner's email will be blocked for future accounts.`
      )
    ) {
      return;
    }
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}`, {
          method: "PATCH",
          body: JSON.stringify({ purchase_blocked: !org.purchase_blocked }),
        }),
      "Couldn't update the purchase block."
    );
  };

  // Posts limits follow the plan's own model: Agency counts one
  // org-wide pool, every other plan counts per channel. The override
  // field and the saved-override list label the posts metric with
  // that unit so the typed number is never ambiguous.
  const postsUnit = org?.entitlements.posts_model === "pool" ? "pool" : "per channel";
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const metricLabel = (key: string, fallback: string) => {
    if (key === "posts_per_month") return `Posts / month (${postsUnit})`;
    if (key.startsWith("posts_per_month_"))
      return `Posts / month · ${cap(key.slice("posts_per_month_".length).replace(/_/g, " "))} (per channel)`;
    return fallback;
  };
  // On per-channel plans the single posts field is replaced by the
  // per-channel list below, so the dropdown only offers it on pool
  // plans (Agency), where one number really is the whole limit.
  const visibleOverrideMetrics = OVERRIDE_METRICS.filter(
    (m) => m.key !== "posts_per_month" || postsUnit === "pool"
  );
  const activeOverrideMetric = visibleOverrideMetrics.some((m) => m.key === overrideMetric)
    ? overrideMetric
    : visibleOverrideMetrics[0].key;
  const [channelInputs, setChannelInputs] = useState<Record<string, string>>({});

  // Per-row saving state: the page-global `saving` flag made every
  // Set button on the page dim and disable together on one click,
  // which reads as all the buttons firing at once (owner report
  // 2026-11-25). Each channel row now saves independently — only
  // the clicked row reacts.
  const [channelSaving, setChannelSaving] = useState<string | null>(null);

  const runChannelSave = async (platform: string, fn: () => Promise<unknown>) => {
    setChannelSaving(platform);
    setError(null);
    try {
      await fn();
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the channel override.");
    } finally {
      setChannelSaving(null);
    }
  };

  const setChannelOverride = (platform: string) => {
    const value = parseInt(channelInputs[platform] ?? "", 10);
    if (isNaN(value) || value < 0) {
      setError("Override value must be a non-negative number.");
      return;
    }
    void runChannelSave(platform, () =>
      apiFetch(`/api/admin/orgs/${orgId}/overrides`, {
        method: "POST",
        body: JSON.stringify({ metric: `posts_per_month_${platform}`, limit_value: value }),
      })
    );
  };

  const removeChannelOverride = (platform: string) => {
    setChannelInputs((prev) => {
      const next = { ...prev };
      delete next[platform];
      return next;
    });
    void runChannelSave(platform, () =>
      apiFetch(`/api/admin/orgs/${orgId}/overrides/posts_per_month_${platform}`, {
        method: "DELETE",
      })
    );
  };

  const addOverride = () => {
    const value = parseInt(overrideValue, 10);
    if (isNaN(value) || value < 0) {
      setError("Override value must be a non-negative number.");
      return;
    }
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}/overrides`, {
          method: "POST",
          body: JSON.stringify({ metric: activeOverrideMetric, limit_value: value }),
        }),
      "Couldn't save the override."
    ).then(() => setOverrideValue(""));
  };

  const removeOverride = (metric: string) =>
    mutate(
      () => apiFetch(`/api/admin/orgs/${orgId}/overrides/${metric}`, { method: "DELETE" }),
      "Couldn't remove the override."
    );

  const toggleTrialChannel = (key: string) =>
    setTrialChannels((prev) =>
      prev.includes(key) ? prev.filter((c) => c !== key) : prev.length >= 2 ? prev : [...prev, key]
    );

  const grantTrial = () => {
    if (!org) return;
    const days = parseInt(trialDays, 10);
    if (trialChannels.length === 0) {
      setError("Pick at least 1 trial channel.");
      return;
    }
    if (isNaN(days) || days < 1 || days > 90) {
      setError("Trial length must be between 1 and 90 days.");
      return;
    }
    if (
      !window.confirm(
        `Grant "${org.name}" a ${days}-day trial on ${trialChannels.join(", ")}? This creates a real trial — the org gets trial limits on those channels until it ends.`
      )
    ) {
      return;
    }
    mutate(
      () =>
        apiFetch(`/api/admin/orgs/${orgId}/grant-trial`, {
          method: "POST",
          body: JSON.stringify({ channels: trialChannels, days }),
        }),
      "Couldn't grant the trial."
    );
  };

  if (loading) {
    return (
      <Card>
        <LoadingRow label="Loading organization…" />
      </Card>
    );
  }

  if (!org) {
    return (
      <div>
        <ErrorAlert message={error || "Organization not found."} />
        <Link href="/orgs" className="text-[13px] font-semibold text-indigo-700 hover:underline">
          ← Back to organizations
        </Link>
      </div>
    );
  }

  return (
    <div>
      <Link
        href="/orgs"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-gray-500 hover:text-gray-900"
      >
        <ArrowLeft size={14} />
        Organizations
      </Link>

      <PageHeader
        title={org.name}
        description={`${org.owner_email || "No owner email"}, ${org.member_count} member${org.member_count === 1 ? "" : "s"}, Created ${org.created_at ? new Date(org.created_at).toLocaleDateString() : "—"}${org.trial_ends_at ? `, Trial ends ${new Date(org.trial_ends_at).toLocaleDateString()}` : ""}${org.last_activity_at ? `, Last activity ${new Date(org.last_activity_at).toLocaleDateString()}` : ""}`}
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={togglePurchaseBlock} disabled={saving}>
              {org.purchase_blocked ? "Unblock purchases" : "Block purchases"}
            </Button>
            <Button
              variant={org.is_suspended ? "primary" : "danger"}
              onClick={toggleSuspend}
              disabled={saving}
            >
              <ShieldAlert size={14} />
              {org.is_suspended ? "Unsuspend workspace" : "Suspend workspace"}
            </Button>
          </div>
        }
      />
      <ErrorAlert message={error} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {org.is_suspended ? (
          <Badge tone="red">Suspended — API access blocked</Badge>
        ) : (
          <Badge tone="green">Active</Badge>
        )}
        <Badge tone="indigo">{org.usage.plan_name}</Badge>
        {org.purchase_blocked && (
          <Badge tone="red">
            Purchases blocked{org.purchase_block_reason ? ` — ${org.purchase_block_reason}` : ""}
          </Badge>
        )}
        {org.plan_slug && <Badge tone="gray">Admin-assigned plan</Badge>}
        <span className="font-mono text-[12px] text-gray-400">{org.id}</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardTitle>Plan & limits</CardTitle>
          <div className="mt-4">
            <label className={labelClassName()}>Assigned plan</label>
            <div className="flex gap-2">
              <select
                value={planSlug}
                onChange={(e) => setPlanSlug(e.target.value)}
                disabled={saving}
                className={inputClassName("flex-1")}
              >
                <option value="">Paddle subscription (default)</option>
                {plans.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name} ({p.slug})
                  </option>
                ))}
              </select>
              <Button variant="primary" onClick={savePlan} disabled={saving}>
                Save
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-gray-400">
              An admin-assigned plan overrides the Paddle subscription. Clear it
              to fall back to billing-derived tiering.
            </p>
          </div>

          <div className="mt-6 border-t border-gray-100 pt-5">
            <label className={labelClassName()}>Assistant WhatsApp number</label>
            <div className="flex gap-2">
              <select
                value={assistantKey}
                onChange={(e) => setAssistantKey(e.target.value)}
                disabled={saving}
                className={inputClassName("flex-1")}
              >
                <option value="primary">Primary (+1)</option>
                <option value="secondary">Secondary (+92)</option>
              </select>
              <Button
                variant="primary"
                onClick={saveAssistantKey}
                disabled={saving || assistantKey === (org.assistant_phone_key || "primary")}
              >
                Save
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-gray-400">
              Which ChatCoat assistant number serves this org's owner — replies,
              daily summaries and the pairing page all use it. Currently served
              by {org.assistant_phone_display || "the primary number"}.
              Assigning the secondary number needs it configured on the AI
              Models page first. (The failover switch moves orgs in bulk; this
              is the per-org control, and the only way to move one back.)
            </p>
          </div>

          <div className="mt-6 border-t border-gray-100 pt-5">
            <h3 className="text-sm font-semibold text-gray-900">Limit overrides</h3>
            <p className="mt-0.5 text-xs text-gray-400">
              Per-organization limits take precedence over plan limits.
            </p>
            <div className="mt-3 flex gap-2">
              <select
                value={activeOverrideMetric}
                onChange={(e) => setOverrideMetric(e.target.value)}
                disabled={saving}
                className={inputClassName()}
              >
                {visibleOverrideMetrics.map((m) => (
                  <option key={m.key} value={m.key}>
                    {metricLabel(m.key, m.label)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={overrideValue}
                onChange={(e) => setOverrideValue(e.target.value)}
                placeholder="Limit"
                disabled={saving}
                className={inputClassName("w-28")}
              />
              <Button onClick={addOverride} disabled={saving}>
                Set
              </Button>
            </div>
            {postsUnit !== "pool" && org.posts_by_channel.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-medium text-gray-700">Posts per channel</p>
                <p className="mt-0.5 text-xs text-gray-400">
                  Override the posts limit for a single connected channel. Channels
                  without an override keep the plan limit.
                </p>
                <ul className="mt-2 space-y-1.5">
                  {org.posts_by_channel.map((ch) => (
                    <li
                      key={ch.platform}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-[13px] ring-1 ring-inset ring-gray-200"
                    >
                      <span className="font-medium text-gray-700">
                        {cap(ch.platform.replace(/_/g, " "))}
                        <span className="ml-2 text-xs font-normal text-gray-400">
                          {ch.used.toLocaleString()} used · limit{" "}
                          {ch.effective_limit.toLocaleString()}
                          {ch.override !== null ? " · overridden" : ""}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          value={
                            channelInputs[ch.platform] ??
                            (ch.override !== null ? String(ch.override) : "")
                          }
                          onChange={(e) =>
                            setChannelInputs((prev) => ({
                              ...prev,
                              [ch.platform]: e.target.value,
                            }))
                          }
                          placeholder="Limit"
                          disabled={channelSaving === ch.platform}
                          className={inputClassName("w-24")}
                        />
                        <Button
                          onClick={() => setChannelOverride(ch.platform)}
                          disabled={channelSaving === ch.platform}
                        >
                          {channelSaving === ch.platform ? "Saving…" : "Set"}
                        </Button>
                        {ch.override !== null && (
                          <button
                            type="button"
                            onClick={() => removeChannelOverride(ch.platform)}
                            disabled={channelSaving === ch.platform}
                            title="Remove override"
                            className="text-gray-400 hover:text-rose-600 disabled:opacity-50"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {Object.keys(org.overrides).length > 0 ? (
              <ul className="mt-3 space-y-1.5">
                {Object.entries(org.overrides).map(([metric, value]) => (
                  <li
                    key={metric}
                    className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-[13px] ring-1 ring-inset ring-gray-200"
                  >
                    <span className="font-medium text-gray-700">
                      {metricLabel(metric, OVERRIDE_METRICS.find((m) => m.key === metric)?.label || metric)}
                    </span>
                    <span className="flex items-center gap-2.5">
                      <span className="tnum font-bold text-gray-900">
                        {value.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeOverride(metric)}
                        title="Remove override"
                        className="text-gray-400 hover:text-rose-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-xs text-gray-400">
                No overrides — plan limits apply.
              </p>
            )}
          </div>

          <div className="mt-6 border-t border-gray-100 pt-5">
            <h3 className="text-sm font-semibold text-gray-900">Grant trial</h3>
            <p className="mt-0.5 text-xs text-gray-400">
              Creates a real trial (the same record as the in-app start) under
              admin authority — the one-trial-per-person rule does not apply.
              Refused while a paid subscription, an active trial, or an
              admin-assigned plan is in the way.
            </p>
            {org.trial_ends_at && new Date(org.trial_ends_at) > new Date() ? (
              <p className="mt-3 text-[13px] font-medium text-emerald-700">
                Trial active — ends{" "}
                {new Date(org.trial_ends_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                .
              </p>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {TRIAL_CHANNELS.map((c) => {
                    const selected = trialChannels.includes(c.key);
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => toggleTrialChannel(c.key)}
                        disabled={saving || (!selected && trialChannels.length >= 2)}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition ${
                          selected
                            ? "bg-indigo-600 text-white ring-indigo-600"
                            : "bg-white text-gray-600 ring-gray-200 hover:ring-gray-300 disabled:opacity-40"
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={trialDays}
                    onChange={(e) => setTrialDays(e.target.value)}
                    disabled={saving}
                    className={inputClassName("w-20")}
                    aria-label="Trial length in days"
                  />
                  <span className="text-xs text-gray-400">days</span>
                  <Button variant="primary" onClick={grantTrial} disabled={saving} className="whitespace-nowrap">
                    Grant trial
                  </Button>
                </div>
              </>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <CardTitle>Usage this month</CardTitle>
            <Badge tone="indigo">{org.usage.plan_name}</Badge>
          </div>
          <div className="mt-5 space-y-5">
            <UsageBar used={org.usage.posts_used} limit={org.usage.posts_limit} label="Posts" />
            <UsageBar
              used={org.usage.ai_credits_used}
              limit={org.usage.ai_credits_limit}
              label="AI credits"
            />
            <UsageBar
              used={org.usage.profiles_used}
              limit={org.usage.profiles_limit}
              label="Connected profiles"
            />
            {(org.usage.x_api_budget_micro > 0 || org.usage.x_api_used_micro > 0) && (
              <XApiUsageRow
                usedMicro={org.usage.x_api_used_micro}
                budgetMicro={org.usage.x_api_budget_micro}
              />
            )}
          </div>
          <p className="mt-5 border-t border-gray-100 pt-4 text-xs text-gray-400">
            Effective limits include plan values plus any overrides.
          </p>
        </Card>
      </div>
    </div>
  );
}
