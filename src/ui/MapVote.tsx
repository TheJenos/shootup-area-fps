import type { Game } from '../game/game';
import type { MapVoteView } from '../game/hudStore';
import type { GameMode } from '../types';
import { MapThumb } from './MapPreview';
import { usePad } from './useInputName';

/** The next map: two new ones or the same again, by vote. Keys 1–3 (the mouse is still the game's), or a tap. */
export function MapVote({ game, vote, mode, nextIn }: { game: Game; vote: MapVoteView; mode: GameMode; nextIn: number }) {
  const pad = usePad();
  const most = Math.max(...vote.options.map((o) => o.votes));
  return (
    <section className="map-vote" aria-label="Vote for the next map">
      <p className="muted">{game.touch ? 'Tap' : 'Vote for'} the next map · {nextIn}</p>
      <div className="options">
        {vote.options.map((o, i) => {
          // ("Misty Fork · Highlands": the place, then what kind of place)
          const [place, kind] = o.name.split(' · ');
          return (
          <button
            key={o.seed}
            type="button"
            className={['option', vote.mine === i && 'mine', o.next && most > 0 && 'leading'].filter(Boolean).join(' ')}
            aria-pressed={vote.mine === i}
            onPointerDown={(e) => { e.stopPropagation(); game.voteMap(i); }}
            // (Pressed with the keyboard: no pointer came first.)
            onClick={(e) => { if (e.detail === 0) game.voteMap(i); }}
          >
            <MapThumb spec={o.spec} mode={mode} size={72} />
            <span className="what">
              <strong>{!game.touch && <kbd>{pad.using ? ['←', '↑', '→'][i] : i + 1}</kbd>} {place}</strong>
              <span className="muted">{o.same ? 'Same map again' : kind ?? 'New map'}</span>
              <span className="votes">{o.votes === 0 ? '—' : `${o.votes} vote${o.votes === 1 ? '' : 's'}`}</span>
            </span>
          </button>
          );
        })}
      </div>
    </section>
  );
}
