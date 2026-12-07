/**
 * Standing check of the collector: recorded minutes through the real code (scripts/coletor/conferir.ts).
 *
 *   node scripts/coletor/conferir.mjs            (exit 1 when something differs)
 *   node scripts/coletor/conferir.mjs --medir    (also CPU and sizes, in fresh processes)
 */
import '../eval/aprendizado/hooks.mjs';

const { check } = await import('./conferir.ts');
const failures = await check();
for (const f of failures) console.error(`✖ ${f}`);
if (failures.length) process.exit(1);
if (process.argv.includes('--medir')) await (await import('./medir.ts')).measure();
