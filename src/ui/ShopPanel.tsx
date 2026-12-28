import type { Game } from '../game/game';
import type { HordeView, ShopView } from '../game/hudStore';
import type { ShopItem } from '../game/shop';
import { useInputName } from './useInputName';

const SECTIONS: { id: ShopItem['section']; label: string }[] = [
  { id: 'gear', label: 'Gear' },
  { id: 'gun', label: 'Guns' },
  { id: 'ability', label: 'Abilities' },
];

/** Horde's shop, open in the breaks: points for gear, guns and abilities, and a vote to start the wave early. */
export function ShopPanel({ game, horde, shop }: { game: Game; horde: HordeView; shop: ShopView }) {
  const input = useInputName();
  const { ready } = shop;
  return (
    <div id="shop" className="overlay">
      <div className="panel-box shop-box" role="dialog" aria-modal="true" aria-labelledby="shop-title" tabIndex={-1} ref={(el) => { if (el && !el.contains(document.activeElement)) el.focus(); }}>
        <header className="shop-head">
          <h3 id="shop-title">Shop</h3>
          <strong className="points">{shop.points}<span className="muted"> points</span></strong>
          <span className="next">Wave {horde.wave} in {horde.startsIn}</span>
        </header>
        {SECTIONS.map(({ id, label }) => {
          const items = shop.items.filter(({ item }) => item.section === id);
          return items.length > 0 && (
            <section key={id}>
              <h4>{label}</h4>
              <div className="goods">
                {items.map(({ item, no }) => (
                  <button key={item.id} type="button" className="good" disabled={no !== null} onClick={() => game.buy(item.id)}>
                    <span className="icon" aria-hidden="true">{item.icon}</span>
                    <span className="what"><strong>{item.name}</strong><small>{item.description}</small></span>
                    <span className="price">{item.price}{no && <small>{no}</small>}</span>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
        <footer className="shop-foot">
          <button type="button" className={ready.me ? 'on' : 'primary'} aria-pressed={ready.me} onClick={() => game.toggleReady()}>
            {ready.me ? 'Ready ✓' : 'Ready'}{ready.of > 1 ? ` (${ready.count}/${ready.of})` : ''}
          </button>
          <span className="muted">The wave starts early once everyone's ready.</span>
          <button type="button" onClick={() => game.closeInventory(true)}>
            Back to game{!game.touch && <> <kbd>{input('shop')}</kbd></>}
          </button>
        </footer>
      </div>
    </div>
  );
}
