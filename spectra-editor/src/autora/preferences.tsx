/**
 * The PDF editor's preferences, as Autora shows them: one short page of what does something here. Spectra's own five pages were a desktop
 * program's (its theme, tray, printer, updates, log files, where Ghostscript is installed): Autora says those, or they do not exist here.
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { LOCALE_NATIVE_NAMES, SHIPPED_LOCALES, setAppLanguage, tChrome, tOcrLanguage } from "../renderer/i18n";
import { loadSettings, saveSettings, type Settings } from "../renderer/lib/app-settings";
import { AUTO_OCR_LANGUAGE } from "../renderer/ocr/language-selection";
import { OCR_LANGUAGES } from "../renderer/ocr/languages";

/** The look every field of the editor has, in either theme. */
const FIELD = "px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded text-sm";
const QUALITIES = ["screen", "ebook", "printer", "prepress", "mrc"] as const;

export function Preferences(): React.ReactElement {
  useTranslation();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
    const next = { ...loadSettings(), [key]: value };
    saveSettings(next);
    setSettings(next);
  };
  const tick = (key: "scanSelectRecognition" | "singleKeyAccelerators" | "runUnrecognizedFieldScripts", label: string, hint: string) => (
    <label className="autora-pref is-tick">
      <input type="checkbox" checked={settings[key]} onChange={(e) => set(key, e.target.checked)} />
      <span>{label}<small>{hint}</small></span>
    </label>
  );
  return (
    <div className="autora-prefs" data-testid="autora-prefs">
      <label className="autora-pref">
        <span>Your name<small>For stamps that say who and when.</small></span>
        <input type="text" className={FIELD} value={settings.identityName} onChange={(e) => set("identityName", e.target.value)} />
      </label>
      <label className="autora-pref">
        <span>Compress starts with</span>
        <select className={FIELD} value={settings.compressionQuality} onChange={(e) => set("compressionQuality", e.target.value)}>
          {QUALITIES.map((q) => <option key={q} value={q}>{tChrome(`panel.compress.${q}`)}</option>)}
        </select>
      </label>
      {tick("scanSelectRecognition", "Words on a scan can be selected", "They are read as a page comes into view. The file stays as it is.")}
      {settings.scanSelectRecognition && (
        <label className="autora-pref is-under">
          <span>Read them in</span>
          <select className={FIELD} value={settings.scanSelectLanguage} onChange={(e) => set("scanSelectLanguage", e.target.value)}>
            <option value={AUTO_OCR_LANGUAGE}>The PDF’s own language, or English</option>
            {OCR_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{tOcrLanguage(l.code)}</option>)}
          </select>
        </label>
      )}
      {tick("singleKeyAccelerators", "One key picks a tool", "H hand, V select, U highlight, X text, D draw, K stamp.")}
      {tick("runUnrecognizedFieldScripts", "Run a form’s own scripts", "Shut off from the network and your files. What a form adds up itself works without this.")}
      <label className="autora-pref">
        <span>Language of the panes</span>
        <select className={FIELD} value={settings.language} onChange={(e) => { set("language", e.target.value); setAppLanguage(e.target.value); }}>
          <option value="system">The same as the browser</option>
          {SHIPPED_LOCALES.map((l) => <option key={l} value={l}>{LOCALE_NATIVE_NAMES[l] ?? l}</option>)}
        </select>
      </label>
    </div>
  );
}
