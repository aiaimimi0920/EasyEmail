import { Button, Notice } from "@neuro/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, dateText, errorMessage, type Page } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { addressText } from "./compose-recipients";
import type { CloudDraft, DraftSummary } from "./cloud-drafts";
import { sendState, type Outgoing } from "./outgoing";
import { jobState, type SendJob } from "./send-jobs";
import { MessageWorkspace } from "./MessageWorkspace";
import { MailArtwork } from "./MailArtwork";
import { useConfirmation } from "./Confirmation";
import {
  DraftDetailPane,
  QueueDetailPane,
  SentDetailPane,
  type DraftOpenIntent,
  type OutgoingSource,
} from "./InboxOutgoingDetail";

export type OutgoingViewKind = "drafts" | "sent" | "queue";

interface UnifiedRow {
  key: string;
  id: string;
  basePath: string;
  source: OutgoingSource;
  title: string;
  subtitle: string;
  tag: string;
  tagTone: "draft" | "sent" | "queue" | "danger";
  timestamp: number;
  draftSummary?: DraftSummary;
  outgoingSummary?: Outgoing;
  jobSummary?: SendJob;
}

function shortDate(value: number): string {
  const d = new Date(value * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("zh-CN", { year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "numeric", day: "numeric" });
}

const VIEW_META: Record<OutgoingViewKind, { region: string; title: string; empty: string }> = {
  drafts: { region: "云端草稿", title: "草稿箱", empty: "暂无云端草稿" },
  sent: { region: "发送记录", title: "已发送", empty: "暂无发送记录" },
  queue: { region: "发送队列", title: "发送队列", empty: "暂无排队任务" },
};

export function InboxOutgoingViews({
  kind,
  accounts,
  revision,
  onEditDraft,
  onChanged,
}: {
  kind: OutgoingViewKind;
  accounts: readonly NormalAccount[];
  revision: number;
  onEditDraft(intent: DraftOpenIntent): void;
  onChanged(): void;
}) {
  const [rows, setRows] = useState<UnifiedRow[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [draftDetail, setDraftDetail] = useState<CloudDraft | null>(null);
  const [sentDetail, setSentDetail] = useState<Outgoing | null>(null);
  const [jobDetail, setJobDetail] = useState<SendJob | null>(null);
  const [pending, setPending] = useState(true);
  const [detailPending, setDetailPending] = useState(false);
  const [error, setError] = useState("");
  const [localRev, setLocalRev] = useState(0);
  const listGen = useRef(0);
  const detailGen = useRef(0);
  const confirm = useConfirmation([kind, selectedKey, revision, localRev]);

  const activeAccounts = accounts.filter(acc => !acc.deleted);
  const accountKey = activeAccounts.map(acc => `${acc.id}:${acc.revision}`).join(",");

  const loadList = useCallback(async () => {
    const current = ++listGen.current;
    setPending(true);
    setError("");
    const segment = kind === "drafts" ? "drafts" : kind === "sent" ? "outgoing" : "send-jobs";
    const sources: { basePath: string; source: OutgoingSource }[] = [
      { basePath: `/${segment}`, source: { kind: "platform", label: "平台邮箱" } },
      ...activeAccounts.map(acc => ({
        basePath: `/normal-accounts/${acc.id}/${segment}`,
        source: { kind: "normal" as const, accountId: acc.id, label: acc.emailAddress },
      })),
    ];
    const settled = await Promise.allSettled(
      sources.map(async entry => {
        const page = await api<Page<DraftSummary | Outgoing | SendJob>>(`${entry.basePath}?limit=25`);
        return { entry, items: page.items };
      }),
    );
    if (current !== listGen.current) return;
    const merged: UnifiedRow[] = [];
    let firstError = "";
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        if (!firstError) firstError = errorMessage(outcome.reason);
        continue;
      }
      const { entry, items } = outcome.value;
      for (const raw of items) {
        if (kind === "drafts") {
          const item = raw as DraftSummary;
          const to = addressText(item.to);
          merged.push({
            key: `${entry.basePath}:${item.id}`,
            id: item.id,
            basePath: entry.basePath,
            source: entry.source,
            title: item.subject || "（无主题）",
            subtitle: to ? `至: ${to}` : entry.source.label,
            tag: item.state === "submitted" ? "已提交" : `云端 v${item.revision}`,
            tagTone: item.state === "submitted" ? "sent" : "draft",
            timestamp: item.updatedAt,
            draftSummary: item,
          });
        } else if (kind === "sent") {
          const item = raw as Outgoing;
          merged.push({
            key: `${entry.basePath}:${item.id}`,
            id: item.id,
            basePath: entry.basePath,
            source: entry.source,
            title: item.contentPurgedAt !== null ? "发送内容已清除" : (item.subject || "（无主题）"),
            subtitle: `至: ${addressText(item.to) || item.from}`,
            tag: item.state === "accepted" ? "已受理" : item.state === "rejected" ? "已拒收" : item.state === "pending" ? "处理中" : "待核对",
            tagTone: item.state === "rejected" ? "danger" : "sent",
            timestamp: item.createdAt,
            outgoingSummary: item,
          });
        } else {
          const item = raw as SendJob;
          merged.push({
            key: `${entry.basePath}:${item.id}`,
            id: item.id,
            basePath: entry.basePath,
            source: entry.source,
            title: item.subject || "任务内容已清除",
            subtitle: `${entry.source.label} · 计划 ${dateText(item.dueAt)}`,
            tag: jobState(item.state),
            tagTone: item.state === "failed" || item.state === "rejected" ? "danger" : "queue",
            timestamp: item.dueAt || item.createdAt,
            jobSummary: item,
          });
        }
      }
    }
    merged.sort((a, b) => b.timestamp - a.timestamp);
    setRows(merged);
    if (firstError && merged.length === 0) setError(firstError);
    setSelectedKey(prev => (prev && merged.some(row => row.key === prev) ? prev : null));
    setPending(false);
  }, [kind, accountKey]);

  useEffect(() => {
    setSelectedKey(null);
    setDraftDetail(null);
    setSentDetail(null);
    setJobDetail(null);
    void loadList();
    return () => { listGen.current++; detailGen.current++; };
  }, [loadList, revision, localRev]);

  const selectedRow = rows.find(row => row.key === selectedKey) ?? null;

  async function openRow(row: UnifiedRow) {
    setSelectedKey(row.key);
    setDraftDetail(null);
    setSentDetail(null);
    setJobDetail(null);
    setError("");
    const current = ++detailGen.current;
    if (kind === "sent" && row.source.kind === "normal" && row.outgoingSummary) {
      setSentDetail(row.outgoingSummary);
      return;
    }
    setDetailPending(true);
    try {
      if (kind === "drafts") {
        const res = await api<{ draft: CloudDraft }>(`${row.basePath}/${row.id}`);
        if (current === detailGen.current) setDraftDetail(res.draft);
      } else if (kind === "sent") {
        const res = await api<{ outgoing: Outgoing }>(`${row.basePath}/${row.id}`);
        if (current === detailGen.current) setSentDetail(res.outgoing);
      } else {
        const res = await api<{ job: SendJob }>(`${row.basePath}/${row.id}`);
        if (current === detailGen.current) setJobDetail(res.job);
      }
    } catch (failure) {
      if (current === detailGen.current) setError(errorMessage(failure));
    } finally {
      if (current === detailGen.current) setDetailPending(false);
    }
  }

  async function deleteDraft(row: UnifiedRow, expectedRevision: number) {
    if (!(await confirm("删除这份云端草稿？已提交发送不会撤销。"))) return;
    setError("");
    try {
      await api(`${row.basePath}/${row.id}`, "DELETE", { expectedRevision });
      if (selectedKey === row.key) { setSelectedKey(null); setDraftDetail(null); }
      setLocalRev(value => value + 1);
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  const meta = VIEW_META[kind];
  const hasItems = rows.length > 0;

  return (
    <section className="inbox-outgoing-wrap" aria-label={meta.region}>
      <MessageWorkspace
        listFirst
        hasItems={hasItems}
        selected={Boolean(selectedRow)}
        readingKey={selectedRow?.key ?? null}
        onBack={() => setSelectedKey(null)}
        list={<>
          {error && <Notice role="alert" tone="danger">{error}</Notice>}
          <div className="inbox-outgoing-bar">
            <span className="inbox-outgoing-title">{meta.title}</span>
            <div className="inbox-list-meta">
              <small role="status">{pending ? "加载中…" : rows.length}</small>
              <Button
                type="button"
                variant="quiet"
                compact
                disabled={pending}
                className="inbox-icon-btn"
                aria-label={`刷新${meta.title}`}
                title="刷新"
                onClick={() => setLocalRev(value => value + 1)}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" /></svg>
              </Button>
            </div>
          </div>
          {!pending && rows.length === 0 ? (
            <div className="inbox-empty"><MailArtwork /><h2>{meta.empty}</h2></div>
          ) : (
            <ul className="message-list">
              {rows.map(row => (
                <li key={row.key}>
                  <div className="message-card-wrap">
                    <Button
                      type="button"
                      variant="quiet"
                      wrap
                      className="message-open"
                      aria-label={row.title}
                      aria-pressed={selectedKey === row.key}
                      onClick={() => void openRow(row)}
                    >
                      <span className="message-summary">
                        <span className="message-from">
                          <bdi>{row.subtitle}</bdi>
                          <time>{shortDate(row.timestamp)}</time>
                        </span>
                        <bdi className="message-subject">{row.title}</bdi>
                        <span className="message-preview-line">
                          <small className="message-snippet">{row.source.label}</small>
                          <small className={`outgoing-tag tone-${row.tagTone}`}>{row.tag}</small>
                        </span>
                      </span>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>}
      >
        {detailPending && <Notice role="status" tone="info">读取详情…</Notice>}
        {!detailPending && selectedRow && kind === "drafts" && draftDetail && (
          <DraftDetailPane
            draft={draftDetail}
            source={selectedRow.source}
            pending={pending}
            onEdit={() => onEditDraft({
              nonce: crypto.randomUUID(),
              kind: selectedRow.source.kind,
              draftId: draftDetail.id,
              accountId: selectedRow.source.accountId,
            })}
            onDelete={() => void deleteDraft(selectedRow, draftDetail.revision)}
          />
        )}
        {!detailPending && selectedRow && kind === "sent" && sentDetail && (
          <SentDetailPane item={sentDetail} source={selectedRow.source} />
        )}
        {!detailPending && selectedRow && kind === "queue" && jobDetail && (
          <QueueDetailPane
            job={jobDetail}
            basePath={selectedRow.basePath}
            onUpdated={next => { setJobDetail(next); setLocalRev(value => value + 1); onChanged(); }}
          />
        )}
      </MessageWorkspace>
    </section>
  );
}
