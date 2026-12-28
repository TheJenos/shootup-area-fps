import { describe, expect, it } from 'vitest';
import { ARMOUR, DAMAGE_PER_POINT, QUICK_REVIVE, REVIVE_POINTS, SHOP, killPoints, stock, wavePoints, whyNot, type Buyer } from '../shop';
import { HordeShop } from '../hordeShop';
import { REVIVE_TIME } from '../downed';
import { BREAK, READY_IN, breakCut, newWave, waveSize, zombieHp } from '../horde';

const buyer = (over: Partial<Buyer> = {}): Buyer =>
  ({ points: 1000, open: true, armour: 0, kit: false, gun: null, abilitySlotFree: true, guns: true, abilities: true, ...over });
const item = (id: string) => SHOP.find((i) => i.id === id)!;

describe('what can be bought', () => {
  it('nothing outside the breaks, and nothing we cannot afford', () => {
    for (const i of SHOP) {
      expect(whyNot(i, buyer())).toBeNull();
      expect(whyNot(i, buyer({ open: false }))).toBe('Closed');
      expect(whyNot(i, buyer({ points: i.price - 1 }))).toBe('1 short');
      expect(whyNot(i, buyer({ points: i.price }))).toBeNull();
    }
  });
  it('not what we have already, nor what there is no room for', () => {
    expect(whyNot(item('armour'), buyer({ armour: ARMOUR }))).toBe('Full');
    expect(whyNot(item('armour'), buyer({ armour: 1 }))).toBeNull();
    expect(whyNot(item('kit'), buyer({ kit: true }))).toBe('Owned');
    expect(whyNot(item('sniper'), buyer({ gun: 'sniper' }))).toBe('Owned');
    expect(whyNot(item('sniper'), buyer({ gun: 'shotgun' }))).toBeNull();
    expect(whyNot(item('medkit'), buyer({ abilitySlotFree: false }))).toBe('Slots full');
  });
  it('only what the mode has', () => {
    expect(stock({ guns: false, abilities: false }).map((i) => i.id)).toEqual(['armour', 'kit']);
    expect(stock({ guns: true, abilities: true })).toHaveLength(SHOP.length);
    expect(whyNot(item('sniper'), buyer({ guns: false }))).not.toBeNull();
  });
});

describe('earnings', () => {
  it('a wave alone buys something small, and never the whole shop', () => {
    const cheapest = Math.min(...SHOP.map((i) => i.price));
    const all = SHOP.reduce((n, i) => n + i.price, 0);
    for (const wave of [1, 3, 5]) {
      const n = waveSize(wave, 1);
      const earned = (n * zombieHp(wave)) / DAMAGE_PER_POINT + n * killPoints('walker') + wavePoints(wave);
      expect(earned).toBeGreaterThan(cheapest);
      expect(earned).toBeLessThan(all);
    }
  });
});

describe('our points through a round', () => {
  const setup = (damage = 0) => {
    const s = { damage, open: true, given: [] as string[], saved: 0 };
    const shop = new HordeShop({
      damage: () => s.damage,
      buyer: () => ({ open: s.open, gun: null, abilitySlotFree: true, guns: true, abilities: true }),
      give: (i) => s.given.push(i.id),
      changed: () => { s.saved++; },
      ready: () => ({ me: false, count: 0, of: 1 }),
    });
    return { s, shop };
  };
  it('come from damage, kills, revives and waves, and go on what we buy', () => {
    const { s, shop } = setup(1005);
    expect(shop.points).toBe(100);
    shop.onKill('brute');
    shop.onRevive();
    shop.onWave(2);
    const before = 100 + killPoints('brute') + REVIVE_POINTS + wavePoints(2);
    expect(shop.points).toBe(before);
    expect(shop.buy('medkit')).toBe(true);
    expect(s.given).toEqual(['medkit']);
    expect(shop.points).toBe(before - item('medkit').price);
    s.open = false;
    expect(shop.buy('grenade')).toBe(false);
    expect(shop.view().items).toEqual([]);
    expect(shop.points).toBe(before - item('medkit').price);
  });
  it('armour soaks damage up first; the kit speeds revives up and outlives us', () => {
    const { shop } = setup(10_000);
    expect(shop.absorb(20)).toBe(20);
    expect(shop.reviveTime).toBe(REVIVE_TIME);
    shop.buy('armour');
    shop.buy('kit');
    expect(shop.absorb(30)).toBe(0);
    expect(shop.absorb(30)).toBe(30 - (ARMOUR - 30));
    expect(shop.armour).toBe(0);
    shop.buy('armour');
    shop.onDeath();
    expect(shop.armour).toBe(0);
    expect(shop.reviveTime).toBe(QUICK_REVIVE);
  });
  it('survive a refresh, and end with the round', () => {
    const a = setup(3000);
    a.shop.buy('armour');
    a.shop.buy('kit');
    a.shop.absorb(10);
    const b = setup(3000);
    b.shop.restore(JSON.parse(JSON.stringify(a.shop.save())));
    expect(b.shop.points).toBe(a.shop.points);
    expect(b.shop.armour).toBe(ARMOUR - 10);
    expect(b.shop.reviveTime).toBe(QUICK_REVIVE);
    b.s.damage = 0;
    b.shop.reset();
    expect(b.shop.save()).toEqual({ extra: 0, armour: 0, kit: false });
    b.shop.restore(undefined);
    expect(b.shop.points).toBe(0);
  });
});

describe('ready for the wave', () => {
  const rec = { ...newWave(2, 2, 0), ready: { a: true as const } };
  it('cuts the break once everyone is, and only while that saves time', () => {
    expect(breakCut(rec, 0, ['a', 'b'])).toBe(false);
    expect(breakCut(rec, 0, ['a'])).toBe(true);
    expect(breakCut(rec, 0, [])).toBe(false);
    expect(breakCut(undefined, 0, ['a'])).toBe(false);
    expect(breakCut(rec, (BREAK - READY_IN) * 1000, ['a'])).toBe(false);
  });
});
