// The buttons of the window when Windows does not draw them: full screen and window without border.
import { useEffect } from 'react';
import { Copy, Minus, Shrink, X } from 'lucide-react';
import { command } from '../api.js';
import { setSettings, useSettings } from './settings.js';
import { t } from './text.js';

const act = action => command('window_action', { action }).catch(() => {});
const HOLD = '.topbar, .home > header, .welcome';

export default function WindowBar() {
  const { look } = useSettings();
  const mode = look.window;
  useEffect(() => {
    if (mode !== 'borderless') return undefined;
    const free = event => event.button === 0 && event.target.closest(HOLD) && !event.target.closest('button, input, select, a, [role=button]');
    const down = event => { if (free(event) && event.detail === 1) act('drag'); };
    const twice = event => { if (free(event)) act('maximize'); };
    window.addEventListener('pointerdown', down); window.addEventListener('dblclick', twice);
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('dblclick', twice); };
  }, [mode]);
  if (mode === 'window') return null;
  return <div className="window-bar" role="group" aria-label={t('Janela do programa')}>
    <button type="button" aria-label={t('Minimizar')} title={t('Minimizar')} onClick={() => act('minimize')}><Minus size={16}/></button>
    {mode === 'full' ? <button type="button" aria-label={t('Sair da tela cheia')} title={`${t('Sair da tela cheia')} (F11)`} onClick={() => setSettings('look', { window: 'window' })}><Shrink size={15}/></button>
      : <button type="button" aria-label={t('Maximizar ou restaurar')} title={t('Maximizar ou restaurar')} onClick={() => act('maximize')}><Copy size={14} style={{ transform: 'scaleX(-1)' }}/></button>}
    <button type="button" className="leave" aria-label={t('Fechar o Edit Master')} title={t('Fechar o Edit Master')} onClick={() => act('close')}><X size={17}/></button>
  </div>;
}
