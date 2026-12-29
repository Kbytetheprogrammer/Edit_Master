// A problem report that a person can read before sending. Nothing private goes in it.

/** Folders, addresses with keys and e-mails say who the person is: only the name of the file stays. */
export const withoutPrivate = text => String(text || '')
  .replace(/(?:file:\/\/\/?)?(?:[A-Za-z]:[\\/]|\\\\)(?:[^\\/:*?"<>|\r\n]+[\\/])*([^\\/:*?"<>|\r\n]*)/g, '…/$1')
  .replace(/\/(?:home|Users|root|tmp|mnt)\/(?:[^/\s:"']+\/)*([^/\s:"']*)/g, '…/$1')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(e-mail)')
  .replace(/([?&](?:key|token|access_token|api_key)=)[^&\s]+/gi, '$1(…)');

const line = (name, value) => (value ? `- ${name}: ${value}` : null);
/** `facts`: { version, build, system, machine, profile, card, errors: [text] }. */
export function makeReport(said, facts) {
  return [
    said.trim() || '(Conte aqui o que você fez e o que aconteceu.)', '', '### Computador e programa',
    line('Edit Master', [facts.version, facts.build && `compilação ${facts.build}`].filter(Boolean).join(', ')), line('Sistema', facts.system), line('Computador', facts.machine), line('Placa em uso', facts.card), line('Perfil', facts.profile), line('Modo', facts.mode),
    ...(facts.errors?.length ? ['', '### Últimos erros', ...facts.errors.map(text => `\`\`\`\n${withoutPrivate(text).replace(/```/g, "'''")}\n\`\`\``)] : []),
  ].filter(item => item !== null).join('\n');
}

const PAGE = 'https://github.com/Kbytetheprogrammer/Edit_Master/issues/new';
/** GitHub and Windows refuse very long addresses, so what does not fit is left for the paste. */
export function reportAddress(title, body, limit = 1900) {
  const make = text => `${PAGE}?${new URLSearchParams({ title, body: text })}`;
  if (make(body).length <= limit) return { address: make(body), whole: true };
  const note = '\n\n(O relatório completo está copiado: cole aqui com Ctrl+V.)';
  let size = body.length;
  while (size > 0 && make(body.slice(0, size) + note).length > limit) size = Math.floor(size * 0.85);
  return { address: make(body.slice(0, size) + note), whole: false };
}
