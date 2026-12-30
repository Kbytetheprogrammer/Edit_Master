// Assina o setup para o atualizador do programa. Só usa o Node, sem nenhum pacote de fora.
//   node assinar.mjs publica                          escreve a parte pública da chave
//   node assinar.mjs assinar <setup.exe> <versão> <compilação>   cria atualizacao.json ao lado do setup
// A chave particular chega pela variável EDIT_MASTER_SIGNING_KEY, que é um segredo do GitHub Actions.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { createReadStream, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function readKey(text) {
  let key;
  try { key = createPrivateKey({ key: Buffer.from(text.trim(), 'base64'), format: 'der', type: 'pkcs8' }); } catch { throw new Error('O segredo não é uma chave criada por criar-chave.html. Copie o texto inteiro de novo.'); }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('O segredo guarda outro tipo de chave. Use a criada por criar-chave.html.');
  return key;
}
// The last 32 bytes of the public key in this format are the key itself.
export const publicPart = key => createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
export function paperOf(key, { version, build, sha256, size, name }) {
  const signature = sign(null, Buffer.from(['edit-master-update', version, build, sha256, size].join('\n')), key).toString('base64');
  return { version, build, sha256, size, name, signature };
}
async function sumOf(file) {
  const sum = createHash('sha256');
  for await (const piece of createReadStream(file)) sum.update(piece);
  return sum.digest('hex');
}

const [, script, action, file, version, build] = process.argv;
if (script && import.meta.filename === script) {
  const secret = process.env.EDIT_MASTER_SIGNING_KEY || '';
  if (!secret) { if (action === 'publica') process.exit(0); console.error('Falta o segredo EDIT_MASTER_SIGNING_KEY.'); process.exit(1); }
  const key = readKey(secret);
  if (action === 'publica') console.log(publicPart(key));
  else {
    if (!/^\d+\.\d+\.\d+$/.test(version) || !/^\d+$/.test(build)) throw new Error('Diga a versão e o número da compilação.');
    const paper = paperOf(key, { version, build: Number(build), sha256: await sumOf(file), size: statSync(file).size, name: basename(file) });
    writeFileSync(join(dirname(file), 'atualizacao.json'), `${JSON.stringify(paper, null, 2)}\n`);
    console.log(`Assinado: ${paper.name}, ${version}, compilação ${build}, SHA-256 ${paper.sha256}`);
  }
}
