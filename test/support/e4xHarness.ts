// Translates one class `Main` and evaluates it against the Shim's XML and XMLList (E4X tests, translate D11).
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from './evalTranslated';
import { XML, XMLList, isXMLValue, toXML, toXMLList, xmlLiteral } from '../../template/shim/XML';

import { isFlashProxy, proxyValues } from '../../template/shim/FlashProxy';
import { Dictionary } from '../../template/shim/Dictionary';

const xmlShim = { XML, XMLList, toXML, toXMLList, xmlLiteral, isXMLValue, isFlashProxy, proxyValues, Dictionary, trace: () => undefined };

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

export function translateMain(body: string): { text: string; diagnostics: Array<{ kind: string; message: string }>; Main: any } {
  const src = `package\n{\n   public class Main\n   {\n${body}\n   }\n}\n`;
  const out = planTranslate([{ className: 'Main', source: src }], sc, tsSyntaxCheck);
  const c = out.classes.find((k) => k.className === 'Main')!;
  let Main: any = null;
  try {
    Main = evalTranslated(c.text, { '../shim': xmlShim, './shim': xmlShim }).Main;
  } catch {
    Main = null;
  }
  return { text: c.text, diagnostics: c.diagnostics as never, Main };
}
