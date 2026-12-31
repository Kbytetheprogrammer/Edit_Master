// "Armazenamento": where the videos, the working files and the program itself live.
import { useEffect, useState } from 'react';
import { ArrowRightLeft, FolderOpen, HardDrive, RotateCcw } from 'lucide-react';
import { openDialog } from '../lab.js';
import * as S from './store.js';
import { changeVideos, changeWork, loadPlaces, moveProgram, openPlace } from './places.js';
import { Button, Row } from './kit.jsx';
import { t } from './text.js';

export const room = bytes => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB` : `${Math.round(bytes / 1e6)} MB`);

/** The drives of the computer, how full each one is, and any other folder. */
function Choices({ drives, current, onChoose, onUsual, onClose }) {
  const other = async () => { const folder = await openDialog({ directory: true, multiple: false, title: t('Escolher pasta') }); if (folder) { onClose(); onChoose(folder); } };
  return <div className="drives">
    {drives.map(drive => <button type="button" key={drive.root} className="drive" onClick={() => { onClose(); onChoose(drive.root); }}>
      <HardDrive size="1.3em" aria-hidden/><span><b>{t('Disco {name}', { name: drive.root.replace(/\\$/, '') })}{current?.toUpperCase().startsWith(drive.root.toUpperCase()) && <em>{t('em uso')}</em>}</b><small>{t('{free} livres de {total}', { free: room(drive.free), total: room(drive.total) })}{drive.removable && ` · ${t('removível')}`}</small>
        <i className="drive-bar"><i style={{ width: `${100 - drive.free / drive.total * 100}%` }}/></i></span></button>)}
    <div className="buttons"><Button icon={FolderOpen} onClick={other}>{t('Outra pasta')}</Button>{onUsual && <Button icon={RotateCcw} onClick={() => { onClose(); onUsual(); }}>{t('Voltar ao padrão')}</Button>}<Button onClick={onClose}>{t('Cancelar')}</Button></div>
  </div>;
}

/** One place: the folder in use, the free space, and the change. */
export function Place({ label, hint, folder, detail, away, chosen, drives, disabled, onChoose, onUsual, onOpen }) {
  const [choosing, setChoosing] = useState(false);
  return <div className="place-line"><Row label={label} hint={hint}>{onOpen && <Button icon={FolderOpen} onClick={onOpen}>{t('Abrir')}</Button>}<Button icon={ArrowRightLeft} disabled={disabled} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{t('Mudar')}</Button></Row>
    <p className="place-now"><span>{folder}</span>{detail && <small>{detail}</small>}</p>
    {away && <p className="warning">{t('A pasta {name} não foi encontrada. Conecte o disco e abra o programa de novo. Até lá, vale a pasta padrão.', { name: away })}</p>}
    {choosing && <Choices drives={drives} current={folder} onChoose={onChoose} onUsual={chosen ? onUsual : null} onClose={() => setChoosing(false)}/>}</div>;
}

const free = place => (place.free === null ? '' : t('{n} livres neste disco', { n: room(place.free) }));
export function Places() {
  const { places, moving } = S.useStore(state => ({ places: state.places, moving: state.tasks.length > 0 }));
  useEffect(() => { loadPlaces().catch(() => {}); }, []);
  if (!places) return null;
  const { videos, work, program, drives } = places;
  return <div className="places">
    <Place label={t('Pasta dos vídeos')} hint={t('Para onde vão as exportações, as gravações de tela e o que você baixa do Media Hub. O que já existe fica onde está.')} {...videos} detail={free(videos)} drives={drives} onChoose={changeVideos} onUsual={() => changeVideos('')} onOpen={() => openPlace('videos')}/>
    <Place label={t('Pasta de trabalho')} hint={t('Proxies, vídeos tratados e componentes e modelos baixados. Ao mudar, tudo vai junto e sai do disco antigo.')} {...work} detail={`${t('Ocupa {n}', { n: room(work.bytes) })} · ${free(work)}`} drives={drives} disabled={moving} onChoose={changeWork} onUsual={() => changeWork('')} onOpen={() => openPlace('work')}/>
    {program && <Place label={t('O programa')} hint={t('Muda o Edit Master de disco sem desinstalar. Projetos e ajustes continuam. O Windows pede permissão.')} {...program} detail={`${t('Ocupa {n}', { n: room(program.bytes) })} · ${free(program)}`} drives={drives.filter(drive => !drive.removable && !program.folder.toUpperCase().startsWith(drive.root.toUpperCase()))} disabled={moving} onChoose={moveProgram}/>}
  </div>;
}
