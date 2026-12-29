// "Minha marca": logo, colours, font, opening and ending, kept for every project.
import { useEffect } from 'react';
import { FolderInput, Plus, Trash2 } from 'lucide-react';
import { fileUrl } from '../api.js';
import { CORNERS } from '../core/brand.js';
import * as S from './store.js';
import { choosePart, dropPart, loadBrand, setBrand, useBrand, wearBrand } from './brand.js';
import { useFonts } from './Inspector.jsx';
import { Button, Color, Row, Section, Select, Slider, Tool } from './kit.jsx';
import { t } from './text.js';

const isPicture = path => /\.(png|jpe?g|webp|gif|bmp)$/i.test(path);
function Part({ part, name, path }) {
  return <Row label={t(name)}>{path && (isPicture(path) ? <img className="brand-art" src={fileUrl(path)} alt=""/> : <video className="brand-art" src={fileUrl(path)} muted preload="metadata"/>)}
    <Button icon={FolderInput} onClick={() => choosePart(part)}>{path ? t('Trocar') : t('Escolher')}</Button>{path && <Tool icon={Trash2} label={t('Remover')} onClick={() => dropPart(part)}/>}</Row>;
}
export default function BrandPanel() {
  const brand = useBrand(); const fonts = [...S.useStore(s => s.ownFonts), ...useFonts()]; const empty = S.useStore(s => !s.project.clips.length);
  useEffect(() => { loadBrand(); }, []);
  const color = (index, value) => setBrand({ colors: value ? brand.colors.map((old, place) => (place === index ? value : old)) : brand.colors.filter((_, place) => place !== index) });
  return <><p className="hint">{t('Guarde aqui o que se repete nos seus vídeos. Fica em todos os projetos, e um clique coloca tudo no lugar.')}</p>
    <Button kind="primary wide" disabled={empty} onClick={() => wearBrand({ logo: true, ends: true, texts: true })}>{t('Usar minha marca neste vídeo')}</Button>
    <Section title={t('Logo')}><Part part="logo" name="Imagem" path={brand.logo}/>
      <Row label={t('Canto')}><Select label={t('Canto')} value={brand.corner} onChange={corner => setBrand({ corner })} options={CORNERS.map(([id, name]) => [id, t(name)])}/></Row>
      <Slider label={t('Tamanho')} value={brand.size} base={12} min={3} max={40} unit="%" onChange={size => setBrand({ size })}/><Slider label={t('Opacidade')} value={brand.opacity} base={100} min={5} max={100} unit="%" onChange={opacity => setBrand({ opacity })}/>
      <Button disabled={empty || !brand.logo} onClick={() => wearBrand({ logo: true })}>{t('Colocar só a logo')}</Button></Section>
    <Section title={t('Cores e fonte')}>
      {brand.colors.map((value, index) => <Row key={index} label={index ? index === 1 ? t('Cor de destaque') : t('Cor {n}', { n: index + 1 }) : t('Cor principal')}><Color label={t('Cor {n}', { n: index + 1 })} value={value} onChange={next => color(index, next)}/><Tool icon={Trash2} label={t('Remover')} onClick={() => color(index, null)}/></Row>)}
      {brand.colors.length < 6 && <Button icon={Plus} onClick={() => setBrand({ colors: [...brand.colors, '#ff7a00'] })}>{t('Adicionar cor')}</Button>}
      <p className="hint">{t('As cores aparecem como sugestão em todo lugar em que se escolhe uma cor.')}</p>
      <Select label={t('Fonte')} value={brand.font} onChange={font => setBrand({ font })} options={[['', t('Não trocar a fonte')], ...(brand.font && !fonts.includes(brand.font) ? [[brand.font, brand.font]] : []), ...fonts.map(name => [name, name])]}/>
      <Button disabled={empty || !(brand.colors.length || brand.font)} onClick={() => wearBrand({ texts: true })}>{t('Usar nos textos e legendas')}</Button></Section>
    <Section title={t('Abertura e encerramento')}><Part part="opening" name="Abertura" path={brand.opening}/><Part part="closing" name="Encerramento" path={brand.closing}/>
      <Button disabled={empty || !(brand.opening || brand.closing)} onClick={() => wearBrand({ ends: true })}>{t('Colocar no começo e no fim')}</Button></Section></>;
}
/** The colours of the brand, offered by the colour window of the system. */
export function BrandColors() {
  const { colors } = useBrand();
  useEffect(() => { loadBrand(); }, []);
  return <datalist id="cores-da-marca">{colors.map(color => <option key={color} value={color}/>)}</datalist>;
}
