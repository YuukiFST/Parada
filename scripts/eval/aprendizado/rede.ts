import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeNetwork, type DecodedNetwork, type EncodedNetwork } from '../../../src/data/codec';

export const ROOT = resolve(import.meta.dirname, '../../..');

export function loadNetwork(): DecodedNetwork {
  const file = resolve(ROOT, 'public/data/network.json');
  return decodeNetwork(JSON.parse(readFileSync(file, 'utf8')) as EncodedNetwork);
}
