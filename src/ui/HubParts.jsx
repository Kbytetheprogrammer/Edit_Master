// Pieces shared by the windows that talk to services outside the program.
import { useState } from 'react';
import { Button, Row } from './kit.jsx';
import { t } from './text.js';

/** Key of a service: typed once, kept in the Windows credential store, never shown again. */
export function KeyField({ ready, busy, brand, onSave, onRemove }) {
  const [key, setKey] = useState('');
  if (ready) return <Row label={t('Chave da {brand}', { brand })} hint={t('Guardada no Cofre de Credenciais do Windows.')}><Button disabled={busy} onClick={onRemove}>{t('Remover chave')}</Button></Row>;
  return <Row stacked label={t('Chave da {brand}', { brand })} hint={t('Fica no Cofre de Credenciais do Windows, fora do projeto.')}>
    <input type="password" autoComplete="off" spellCheck="false" aria-label={t('Chave da {brand}', { brand })} value={key} onChange={event => setKey(event.target.value)} placeholder={t('Cole a chave aqui')}/>
    <Button disabled={busy || !key.trim()} onClick={async () => { if (await onSave(key.trim())) setKey(''); }}>{t('Salvar chave')}</Button></Row>;
}

/** Last message of the window: what happened or what went wrong. */
export const Feedback = ({ value }) => (value ? <p className={value.bad ? 'problem' : 'hub-note'} role={value.bad ? 'alert' : 'status'}>{value.text}</p> : null);
