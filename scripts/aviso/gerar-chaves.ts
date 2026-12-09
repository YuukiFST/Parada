/**
 * Makes the VAPID key pair "Me avise" with the app closed needs (docs/avisos.md, "Publicar").
 *
 *   node scripts/aviso/gerar-chaves.ts
 *
 * Prints the two values and the two commands that store them as secrets. Run it once, on your own
 * machine: the private key is shown only here and is never committed.
 */
import { gerarChaves } from '../../src/aviso/vapid.ts';

const { publica, privada } = await gerarChaves();
console.log(`VAPID_PUBLICA=${publica}`);
console.log(`VAPID_PRIVADA=${privada}`);
console.log('\nGuarde cada valor como segredo do Worker (o comando pede o valor):');
console.log('  npx wrangler secret put VAPID_PUBLICA');
console.log('  npx wrangler secret put VAPID_PRIVADA');
