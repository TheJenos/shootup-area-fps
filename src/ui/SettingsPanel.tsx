import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { isValidName } from './playerName';
import {
  ACTIONS, CROSSHAIR_COLORS, CROSSHAIR_SIZE_MAX, CROSSHAIR_SIZE_MIN, FOV_MAX, FOV_MIN, HUD_SCALE_MAX, HUD_SCALE_MIN,
  MOTION_OPTIONS, PAD_SENSITIVITY_MAX, PAD_SENSITIVITY_MIN, QUALITIES, RESERVED_KEYS, SENSITIVITY_MAX, SENSITIVITY_MIN, TEAM_COLOR_OPTIONS, keyLabel, settings, type Action, type Settings,
} from '../game/settings';
import { TOUCH } from '../game/device';
import { hints } from '../game/hints';
import { padState } from '../game/gamepad';
import { FRIENDLY_COLORS } from '../game/palette';
import { TEAMS, TEAM_INFO } from '../game/modes';
import { CAN_VIBRATE } from '../game/phone';
import { Crosshair } from './Crosshair';
import { useDialogFocus } from './useDialogFocus';
import { MenuTabs, type MenuTab } from './MenuShell';

export function useSettings(): Settings {
  return useSyncExternalStore(settings.subscribe, settings.get);
}

interface Props {
  onClose(): void;
  /** In the lobby: the player's name, changeable here (not in a match: the room knows us by it) */
  profile?: { name: string; onRename(name: string): void };
}

type SettingsTab = 'controls' | 'video' | 'audio' | 'access';
/** The tabs down the side, as in the lobby's menu (touch screens have no keys to bind: "Look" instead) */
const SETTINGS_TABS: (MenuTab & { id: SettingsTab })[] = [
  TOUCH
    ? { id: 'controls', label: 'Look', short: 'Look', icon: '◉', sub: 'Sensitivity, fullscreen' }
    : { id: 'controls', label: 'Controls', short: 'Controls', icon: '▤', sub: 'Mouse and keys' },
  { id: 'video', label: 'Video', short: 'Video', icon: '▣', sub: 'Display and crosshair' },
  { id: 'audio', label: 'Audio', short: 'Audio', icon: '♪', sub: 'Volume and 3D sound' },
  { id: 'access', label: 'Accessibility', short: 'Access', icon: '◑', sub: 'Colours, motion, size' },
];

/** Reopening settings goes back to the tab you were on (for this visit). */
let lastTab: SettingsTab = 'controls';
const rememberTab = (t: SettingsTab) => { lastTab = t; };

/**
 * Mouse, video, crosshair, audio, accessibility and key bindings, a tab each down the side. Opened over
 * the lobby or the pause menu (and the lobby's has your name at the top).
 */
export function SettingsPanel({ onClose, profile }: Props) {
  const current = useSettings();
  const [draftName, setDraftName] = useState(profile?.name ?? '');
  const [renamed, setRenamed] = useState(false);
  const nameValid = isValidName(draftName.trim());
  const rename = (e: FormEvent) => {
    e.preventDefault();
    const name = draftName.trim();
    if (!profile || !nameValid || name === profile.name) return;
    profile.onRename(name);
    setRenamed(true);
  };
  const pad = useSyncExternalStore(padState.subscribe, padState.get);
  const [listening, setListening] = useState<Action | null>(null);
  const [tipsReset, setTipsReset] = useState(false);
  const [tab, setTab] = useState<SettingsTab>(lastTab);
  const [confirmReset, setConfirmReset] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);

  // Esc closes the panel (unless we're waiting for a key to bind, which handles Esc itself).
  useEffect(() => {
    if (listening) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [listening, onClose]);

  // While waiting for a key, swallow it before the game (or the browser) sees it.
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!RESERVED_KEYS.has(e.code)) settings.bind(listening, e.code);
      setListening(null);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [listening]);

  return (
    <div id="settings" className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="panel-box menu-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="menu-dialog-head">
          <h3 id="settings-title">Settings</h3>
          {!TOUCH && <span className="muted esc-hint">Saved as you go · <kbd>Esc</kbd> closes</span>}
        </header>

        {profile && (
          <form className="profile-row" onSubmit={rename} aria-label="Profile">
            <label className="setting">
              <span>Your name</span>
              <input
                value={draftName}
                onChange={(e) => { setDraftName(e.target.value); setRenamed(false); }}
                maxLength={16}
                autoComplete="off"
                aria-label="Your name"
              />
            </label>
            <button type="submit" disabled={!nameValid || draftName.trim() === profile.name}>{renamed ? 'Saved' : 'Rename'}</button>
            <small className="muted">2–16 characters: letters, numbers, spaces, - or _. The leaderboard shows the name you last played with.</small>
          </form>
        )}

        <div className="menu-dialog-main">
          <div className="menu-dialog-rail">
            <MenuTabs
              label="Settings"
              idPrefix="settings-"
              tabs={SETTINGS_TABS}
              active={tab}
              onSelect={(id) => { setTab(id as SettingsTab); rememberTab(id as SettingsTab); }}
            />
          </div>

          <div className="menu-dialog-body" role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'controls' && (
          <>
        <section>
          <h4>{TOUCH ? 'Look' : 'Mouse'}</h4>
          <label className="setting">
            <span>{TOUCH ? 'Look sensitivity' : 'Sensitivity'}</span>
            <input
              type="range"
              min={SENSITIVITY_MIN}
              max={SENSITIVITY_MAX}
              step={0.05}
              value={current.sensitivity}
              onChange={(e) => settings.update({ sensitivity: Number(e.target.value) })}
            />
            <input
              type="number"
              className="number"
              min={SENSITIVITY_MIN}
              max={SENSITIVITY_MAX}
              step={0.05}
              value={current.sensitivity}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= SENSITIVITY_MIN && v <= SENSITIVITY_MAX) settings.update({ sensitivity: v });
              }}
            />
          </label>
          <label className="setting">
            <span>Aim sensitivity</span>
            <input
              type="range"
              min={SENSITIVITY_MIN}
              max={SENSITIVITY_MAX}
              step={0.05}
              value={current.aimSensitivity}
              onChange={(e) => settings.update({ aimSensitivity: Number(e.target.value) })}
            />
            <span className="number-readout">{current.aimSensitivity.toFixed(2)}×</span>
          </label>
          {!TOUCH && (
            <label className="setting check">
              <input
                type="checkbox"
                checked={current.aimToggle}
                onChange={(e) => settings.update({ aimToggle: e.target.checked })}
              />
              <span>Toggle aim (click right mouse button once instead of holding it)</span>
            </label>
          )}
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.invertY}
              onChange={(e) => settings.update({ invertY: e.target.checked })}
            />
            <span>Invert vertical look</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.fullscreen}
              onChange={(e) => settings.update({ fullscreen: e.target.checked })}
            />
            <span>
              {TOUCH
                ? 'Fullscreen while playing (also holds the screen in landscape on Android)'
                : 'Fullscreen while playing (in Chrome / Edge this stops Ctrl+W from closing the tab)'}
            </span>
          </label>
        </section>
        {(!TOUCH || pad.connected) && (
        <section>
          <h4>Controller</h4>
          <label className="setting">
            <span>Look speed</span>
            <input
              type="range"
              min={PAD_SENSITIVITY_MIN}
              max={PAD_SENSITIVITY_MAX}
              step={0.05}
              value={current.padSensitivity}
              onChange={(e) => settings.update({ padSensitivity: Number(e.target.value) })}
            />
            <span className="number-readout">{current.padSensitivity.toFixed(2)}×</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.padSlowdown}
              onChange={(e) => settings.update({ padSlowdown: e.target.checked })}
            />
            <span>Turn slower with an enemy near the crosshair</span>
          </label>
          <p className="muted hint">
            {pad.connected ? 'Connected. What each button does is in the pause menu, under Controls.' : 'Plug one in (or pair it) and press any of its buttons in a match.'}
          </p>
        </section>
        )}
        {!TOUCH && (
        <section>
          <h4>Key bindings</h4>
          <p className="muted hint">
            Click a key, then press the new one. Taking a key used elsewhere swaps the two. <kbd>Esc</kbd> cancels.
          </p>
          <div className="bindings">
            {ACTIONS.map(({ action, label }) => (
              <div key={action} className="binding">
                <span>{label}</span>
                <button
                  className={listening === action ? 'key listening' : 'key'}
                  onClick={() => setListening(listening === action ? null : action)}
                >
                  {listening === action ? 'Press a key…' : keyLabel(current.bindings[action])}
                </button>
              </div>
            ))}
          </div>
          <p className="muted hint">Shooting is always left click; <kbd>Esc</kbd> always pauses.</p>
        </section>
        )}
          </>
        )}
        {tab === 'video' && (
          <>
        <section>
          <h4>Display</h4>
          <label className="setting">
            <span>Field of view</span>
            <input
              type="range"
              min={FOV_MIN}
              max={FOV_MAX}
              step={1}
              value={current.fov}
              onChange={(e) => settings.update({ fov: Number(e.target.value) })}
            />
            <span className="number-readout">{current.fov}°</span>
          </label>
          <div className="setting">
            <span>Quality</span>
            <div className="choices" role="radiogroup" aria-label="Graphics quality">
              {QUALITIES.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  role="radio"
                  aria-checked={current.quality === q.value}
                  className={current.quality === q.value ? 'choice selected' : 'choice'}
                  title={q.hint}
                  onClick={() => settings.update({ quality: q.value })}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          <p className="muted hint">{QUALITIES.find((q) => q.value === current.quality)?.hint}</p>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.showFps}
              onChange={(e) => settings.update({ showFps: e.target.checked })}
            />
            <span>Show FPS counter</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.minimap}
              onChange={(e) => settings.update({ minimap: e.target.checked })}
            />
            <span>Radar (top-left map with teammates, flags and pickups)</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.killcam}
              onChange={(e) => settings.update({ killcam: e.target.checked })}
            />
            <span>Kill cam (see how you died, through your killer's eyes)</span>
          </label>
        </section>
        <section>
          <h4>Crosshair</h4>
          <div className="crosshair-row">
            <div className="crosshair-preview"><Crosshair /></div>
            <div className="crosshair-options">
              <div className="swatches" role="radiogroup" aria-label="Crosshair colour">
                {CROSSHAIR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={current.crosshairColor === c}
                    className={current.crosshairColor === c ? 'swatch selected' : 'swatch'}
                    style={{ background: c }}
                    aria-label={c}
                    onClick={() => settings.update({ crosshairColor: c })}
                  />
                ))}
                <input
                  type="color"
                  value={current.crosshairColor}
                  aria-label="Custom crosshair colour"
                  onChange={(e) => settings.update({ crosshairColor: e.target.value })}
                />
              </div>
              <label className="setting">
                <span>Size</span>
                <input
                  type="range"
                  min={CROSSHAIR_SIZE_MIN}
                  max={CROSSHAIR_SIZE_MAX}
                  step={0.05}
                  value={current.crosshairSize}
                  onChange={(e) => settings.update({ crosshairSize: Number(e.target.value) })}
                />
                <span className="number-readout">{current.crosshairSize.toFixed(2)}×</span>
              </label>
            </div>
          </div>
        </section>
          </>
        )}
        {tab === 'audio' && (
          <>
        <section>
          <label className="setting">
            <span>Sound effects</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={current.sfxVolume}
              onChange={(e) => settings.update({ sfxVolume: Number(e.target.value) })}
            />
            <span className="number-readout">{Math.round(current.sfxVolume * 100)}%</span>
          </label>
          <label className="setting">
            <span>Music</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={current.musicVolume}
              onChange={(e) => settings.update({ musicVolume: Number(e.target.value) })}
            />
            <span className="number-readout">{Math.round(current.musicVolume * 100)}%</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.spatialAudio}
              onChange={(e) => settings.update({ spatialAudio: e.target.checked })}
            />
            <span>3D audio for headphones (hear what's behind, above and below you)</span>
          </label>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.screenShake}
              onChange={(e) => settings.update({ screenShake: e.target.checked })}
            />
            <span>Screen shake when hit</span>
          </label>
        </section>
          </>
        )}
        {tab === 'access' && (
          <>
        <section>
          <div className="setting">
            <span>Team colours</span>
            <div className="choices" role="radiogroup" aria-label="Team colours">
              {TEAM_COLOR_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={current.teamColors === o.value}
                  className={current.teamColors === o.value ? 'choice selected' : 'choice'}
                  title={o.hint}
                  onClick={() => settings.update({ teamColors: o.value })}
                >
                  <span className="team-swatches" aria-hidden="true">
                    {TEAMS.map((t) => <i key={t} style={{ background: o.value === 'friendly' ? FRIENDLY_COLORS[t] : TEAM_INFO[t].color }} />)}
                  </span>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <p className="muted hint">{TEAM_COLOR_OPTIONS.find((o) => o.value === current.teamColors)?.hint}</p>
          <label className="setting check">
            <input
              type="checkbox"
              checked={current.softFlash}
              onChange={(e) => settings.update({ softFlash: e.target.checked })}
            />
            <span>Dark flashbangs (go dark instead of bright white, for sensitive eyes)</span>
          </label>
          {(CAN_VIBRATE || pad.connected) && (
            <label className="setting check">
              <input
                type="checkbox"
                checked={current.vibration}
                onChange={(e) => settings.update({ vibration: e.target.checked })}
              />
              <span>Vibrate when hit, on a kill and on dying</span>
            </label>
          )}
          <div className="setting">
            <span>Reduce motion</span>
            <div className="choices" role="radiogroup" aria-label="Reduce motion">
              {MOTION_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={current.reduceMotion === o.value}
                  className={current.reduceMotion === o.value ? 'choice selected' : 'choice'}
                  title={o.hint}
                  // Turning it on also stops the camera shake; the checkbox above stays honest.
                  onClick={() => settings.update({ reduceMotion: o.value, ...(o.value === 'reduce' ? { screenShake: false } : {}) })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <p className="muted hint">{MOTION_OPTIONS.find((o) => o.value === current.reduceMotion)?.hint}</p>
          <label className="setting">
            <span>HUD size</span>
            <input
              type="range"
              min={HUD_SCALE_MIN}
              max={HUD_SCALE_MAX}
              step={0.05}
              value={current.hudScale}
              onChange={(e) => settings.update({ hudScale: Number(e.target.value) })}
            />
            <span className="number-readout">{Math.round(current.hudScale * 100)}%</span>
          </label>
          <p className="muted hint">Health, ammo, abilities and the score grow from their corners. Large sizes suit wide screens.</p>
          <div className="setting">
            <span>Tips</span>
            <button type="button" onClick={() => { hints.reset(); setTipsReset(true); }}>
              {tipsReset ? 'Tips will show again' : 'Show the one-time tips again'}
            </button>
          </div>
        </section>
          </>
        )}
          </div>
        </div>

        <footer className="menu-dialog-foot">
          {confirmReset ? (
            <span className="confirm">
              Reset every setting?
              <button className="danger solid" onClick={() => { settings.reset(); setConfirmReset(false); }}>Reset</button>
              <button onClick={() => setConfirmReset(false)}>Keep</button>
            </span>
          ) : (
            <button className="danger" onClick={() => setConfirmReset(true)}>Reset to defaults</button>
          )}
          <button type="button" className="primary push" onClick={onClose} autoFocus>Done</button>
        </footer>
      </div>
    </div>
  );
}
