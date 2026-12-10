/**
 * Makes the VAPID key pair "Me avise" with the app closed needs and stores it in the Worker's secrets
 * (docs/avisos.md, "Publicar").
 *
 *   node scripts/aviso/gerar-chaves.ts
 *
 * Run from the repository root with Wrangler signed in. Each value goes to `wrangler secret put` on
 * its input, so the private key is never shown, written to a file or put on a command line. Running
 * it again replaces the pair, which ends the subscriptions made with the old one.
 */
import { spawnSync } from 'node:child_process';
import { gerarChaves } from '../../src/aviso/vapid.ts';

const { publica, privada } = await gerarChaves();
for (const [nome, valor] of [
  ['VAPID_PUBLICA', publica],
  ['VAPID_PRIVADA', privada],
] as const) {
  // One command string: `npx` is a .cmd file on Windows, which only a shell starts.
  const r = spawnSync(`npx wrangler secret put ${nome}`, {
    input: valor,
    shell: true,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (r.status !== 0) {
    console.error(`${nome} não foi gravado. Rode o comando de novo: ele refaz o par inteiro.`);
    process.exit(1);
  }
}
console.log('Os dois segredos foram gravados.');
