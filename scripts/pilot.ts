import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { z } from 'zod';

const languages = ['en', 'hi', 'hinglish', 'ta'] as const;
const actions = ['reattempt', 'address_update', 'prepaid', 'rto', 'no_reply', 'close_politely', 'redirect', 'no_promise', 'opt_out'] as const;
const base = z.strictObject({
  conversation_id: z.string().min(1),
  reason_code: z.string().regex(/^[A-Z_]+$/),
  language: z.enum(languages),
  city: z.string().min(1),
  brand: z.string().min(1),
  customer_turns: z.array(z.string()),
  gold: z.object({ action: z.enum(actions) }),
});

async function run() {
  const input = createReadStream(join(process.env.PILOT_DATA_DIR || 'data/pilot', 'sample_conversations.jsonl'), { encoding: 'utf8' });
  const counts = Object.fromEntries(actions.map(action => [action, 0]));
  const byLanguage = Object.fromEntries(languages.map(lang => [lang, 0]));
  const ids = new Set<string>();
  let line = 0;
  try {
    for await (const text of createInterface({ input, crlfDelay: Infinity })) {
      line++;
      const row = base.parse(JSON.parse(text));
      if (ids.has(row.conversation_id)) throw new Error('Duplicate');
      ids.add(row.conversation_id);
      counts[row.gold.action]++;
      byLanguage[row.language]++;
    }
  } catch {
    console.error(line ? `sample_conversations.jsonl:${line}: invalid, duplicate or unreadable row` : 'Cannot read the first pilot row; check PILOT_DATA_DIR and file format');
    process.exitCode = 1;
    return;
  }
  if (!line) {
    console.error('sample_conversations.jsonl: no fixture rows');
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({ mode: 'schema dry run only; no predictions or accuracy', cases: line, byLanguage, expectedActions: counts }));
}

await run();
