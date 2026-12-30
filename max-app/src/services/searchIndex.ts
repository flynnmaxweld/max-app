import type { AnyMaxRecord, RecordKind } from '../types/domain';

export interface SearchResult {
  record: AnyMaxRecord;
  title: string;
  snippet: string;
  score: number;
}

export interface SearchOptions {
  kind?: RecordKind | 'all';
  tag?: string;
  limit?: number;
}

interface IndexedDoc {
  record: AnyMaxRecord;
  title: string;
  titleLower: string;
  bodyText: string;
  bodyLower: string;
  tagsLower: string[];
  tokens: Set<string>;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/)
    .filter((t) => t.length >= 2);
}

function extractTitleAndBody(rec: AnyMaxRecord): { title: string; body: string } {
  switch (rec.kind) {
    case 'task':
      return {
        title: rec.title,
        body: [rec.notes, rec.dueDate ?? '', ...rec.subtasks.map((s) => s.title)].join(' '),
      };
    case 'event':
      return {
        title: rec.title,
        body: [rec.notes, rec.location, rec.startInstant].join(' '),
      };
    case 'account':
      return {
        title: rec.name,
        body: `${rec.type} ${rec.currency}`,
      };
    case 'transaction':
      return {
        title: rec.merchantOrNote || rec.category,
        body: `${rec.txType} ${rec.category} ${rec.date} ${(rec.amountMinor / 100).toFixed(2)}`,
      };
    case 'budget':
      return {
        title: `${rec.category} (${rec.month})`,
        body: `${rec.currency} ${(rec.limitMinor / 100).toFixed(2)}`,
      };
    case 'note':
      return {
        title: rec.title,
        body: rec.contentText,
      };
    case 'journal':
      return {
        title: `Journal · ${rec.date}`,
        body: [rec.prompt, rec.mood ?? '', rec.contentText].join(' '),
      };
    case 'project':
      return {
        title: rec.title,
        body: [rec.description, rec.status, ...rec.milestones.map((m) => m.title)].join(' '),
      };
    case 'habit':
      return {
        title: rec.title,
        body: `${rec.cadence} ${rec.routineTime}`,
      };
    case 'goal':
      return {
        title: rec.title,
        body: `${rec.category} ${rec.notes} ${rec.currency}`,
      };
    case 'attachment':
      return {
        title: rec.fileName,
        body: rec.mimeType,
      };
  }
}

/**
 * In-memory inverted search index built after unlock and cleared on lock().
 */
export class SearchIndex {
  private docs = new Map<string, IndexedDoc>();
  private inverted = new Map<string, Set<string>>();

  size(): number {
    return this.docs.size;
  }

  clear(): void {
    this.docs.clear();
    this.inverted.clear();
  }

  rebuild(records: AnyMaxRecord[]): void {
    this.clear();
    for (const rec of records) {
      if (!rec.deleted) {
        this.upsert(rec);
      }
    }
  }

  remove(recordId: string): void {
    const existing = this.docs.get(recordId);
    if (!existing) return;
    for (const tok of existing.tokens) {
      const bucket = this.inverted.get(tok);
      if (bucket) {
        bucket.delete(recordId);
        if (bucket.size === 0) this.inverted.delete(tok);
      }
    }
    this.docs.delete(recordId);
  }

  upsert(record: AnyMaxRecord): void {
    this.remove(record.id);
    if (record.deleted) return;

    const { title, body } = extractTitleAndBody(record);
    const titleLower = title.toLowerCase();
    const bodyLower = body.toLowerCase();
    const tagsLower = record.tags.map((t) => t.toLowerCase());
    const tokenSet = new Set<string>([
      ...tokenize(title),
      ...tokenize(body),
      ...tagsLower.flatMap((t) => tokenize(t)),
    ]);

    const doc: IndexedDoc = {
      record,
      title: title || '(Untitled)',
      titleLower,
      bodyText: body.trim(),
      bodyLower,
      tagsLower,
      tokens: tokenSet,
    };

    this.docs.set(record.id, doc);
    for (const tok of tokenSet) {
      let bucket = this.inverted.get(tok);
      if (!bucket) {
        bucket = new Set<string>();
        this.inverted.set(tok, bucket);
      }
      bucket.add(record.id);
    }
  }

  search(query: string, options?: SearchOptions): SearchResult[] {
    const q = query.trim().toLowerCase();
    const kindFilter = options?.kind && options.kind !== 'all' ? options.kind : null;
    const tagFilter = options?.tag ? options.tag.trim().toLowerCase() : null;
    const limit = options?.limit ?? 100;

    let candidateIds: Iterable<string>;
    const qTokens = tokenize(q);

    if (qTokens.length > 0 && qTokens[0].length >= 2) {
      // Narrow via inverted index prefix match on the first token for fast <300ms lookup at 20k records
      const firstTok = qTokens[0];
      const matched = new Set<string>();
      const exact = this.inverted.get(firstTok);
      if (exact) {
        for (const id of exact) matched.add(id);
      }
      for (const [tok, ids] of this.inverted.entries()) {
        if (tok !== firstTok && tok.startsWith(firstTok)) {
          for (const id of ids) matched.add(id);
        }
      }
      candidateIds = matched;
    } else {
      candidateIds = this.docs.keys();
    }

    const results: SearchResult[] = [];

    for (const id of candidateIds) {
      const doc = this.docs.get(id);
      if (!doc) continue;
      if (kindFilter && doc.record.kind !== kindFilter) continue;
      if (tagFilter && !doc.tagsLower.includes(tagFilter)) continue;

      let score = 1;
      if (q) {
        const titleIdx = doc.titleLower.indexOf(q);
        const bodyIdx = doc.bodyLower.indexOf(q);
        const tagMatch = doc.tagsLower.some((t) => t.includes(q));

        if (titleIdx === 0) score = 100;
        else if (titleIdx > 0) score = 70;
        else if (tagMatch) score = 50;
        else if (bodyIdx >= 0) score = 30;
        else {
          // Check all query tokens match somewhere
          const allTokensMatch =
            qTokens.length > 0 &&
            qTokens.every(
              (qt) =>
                doc.titleLower.includes(qt) ||
                doc.bodyLower.includes(qt) ||
                doc.tagsLower.some((t) => t.includes(qt))
            );
          if (!allTokensMatch) continue;
          score = 20;
        }
      }

      results.push({
        record: doc.record,
        title: doc.title,
        snippet: doc.bodyText.slice(0, 140),
        score,
      });
    }

    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.record.updatedAt.localeCompare(a.record.updatedAt);
    });

    return results.slice(0, limit);
  }
}
