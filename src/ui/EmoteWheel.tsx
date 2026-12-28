import { EMOTES } from '../game/emotes';
import type { Game } from '../game/game';
import { usePad } from './useInputName';

/** The emotes round the middle of the screen while the key is held; on touch, tap one. */
export function EmoteWheel({ game, pick, touch }: { game: Game; pick: number; touch: boolean }) {
  const pad = usePad();
  return (
    <div id="emote-wheel" className={touch ? 'touch' : undefined} role="menu" aria-label="Emotes">
      {EMOTES.map((e, i) => (
        <button
          key={e.kind}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={`emote-slot s${i}${i === pick ? ' on' : ''}`}
          onPointerDown={touch ? (ev) => { ev.preventDefault(); ev.stopPropagation(); game.emote(e.kind); } : undefined}
        >
          <span className="icon" aria-hidden>{e.icon}</span>
          <span>{e.label}</span>
          {!touch && !pad.using && <kbd>{i + 1}</kbd>}
        </button>
      ))}
    </div>
  );
}
