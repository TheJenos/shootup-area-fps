import { ARMOUR, DAMAGE_PER_POINT, QUICK_REVIVE, REVIVE_POINTS, SHOP, killPoints, stock, wavePoints, whyNot, type Buyer, type ShopItem, type ShopItemId } from './shop';
import { REVIVE_TIME } from './downed';
import type { ShopView } from './hudStore';
import type { ZombieKind } from '../types';

/** What a refreshed tab gets back (session.ts) */
export interface ShopSave {
  /** Points beyond those the damage earned; below zero once more has been spent than that */
  extra: number;
  armour: number;
  kit: boolean;
}

/** What the shop needs from the game */
export interface ShopApi {
  /** Damage dealt this round */
  damage(): number;
  buyer(): Omit<Buyer, 'points' | 'armour' | 'kit'>;
  /** Hand over a gun or an ability (gear stays here) */
  give(item: ShopItem): void;
  /** Our points or things changed: remember them */
  changed(): void;
  /** Everyone who has to be ready for the wave to start early, and who is */
  ready(): { me: boolean; count: number; of: number };
}

/** Our own points, armour and kit for the round, and spending them. */
export class HordeShop {
  private extra = 0;
  private plates = 0;
  private kit = false;

  constructor(private readonly api: ShopApi) {}

  get points(): number {
    return Math.floor(this.api.damage() / DAMAGE_PER_POINT) + this.extra;
  }

  /** What's left of our armour */
  get armour(): number {
    return this.plates;
  }

  /** Seconds it takes us to get someone up */
  get reviveTime(): number {
    return this.kit ? QUICK_REVIVE : REVIVE_TIME;
  }

  /** A new round: everyone starts with nothing */
  reset(): void {
    this.extra = 0;
    this.plates = 0;
    this.kit = false;
  }

  save(): ShopSave {
    return { extra: this.extra, armour: this.plates, kit: this.kit };
  }

  restore(s: ShopSave | undefined): void {
    this.extra = Number(s?.extra) || 0;
    this.plates = Math.max(0, Math.min(ARMOUR, Number(s?.armour) || 0));
    this.kit = s?.kit === true;
  }

  private earn(points: number): number {
    this.extra += points;
    this.api.changed();
    return points;
  }

  onKill(kind: ZombieKind | undefined): void {
    this.earn(killPoints(kind));
  }

  onRevive(): number {
    return this.earn(REVIVE_POINTS);
  }

  onWave(wave: number): number {
    return this.earn(wavePoints(wave));
  }

  /** The armour takes what it can of a hit; returns what gets through */
  absorb(amount: number): number {
    const soaked = Math.min(this.plates, amount);
    this.plates -= soaked;
    return amount - soaked;
  }

  /** Dead: the plates are gone (the kit stays) */
  onDeath(): void {
    this.plates = 0;
  }

  private buyer(): Buyer {
    return { ...this.api.buyer(), points: this.points, armour: this.plates, kit: this.kit };
  }

  /** Buy it, if we can. Returns whether we did. */
  buy(id: ShopItemId): boolean {
    const item = SHOP.find((i) => i.id === id);
    if (!item || whyNot(item, this.buyer())) return false;
    this.extra -= item.price;
    if (item.id === 'armour') this.plates = ARMOUR;
    else if (item.id === 'kit') this.kit = true;
    else this.api.give(item);
    this.api.changed();
    return true;
  }

  view(): ShopView {
    const b = this.buyer();
    return {
      points: b.points,
      armour: Math.ceil(b.armour),
      open: b.open,
      items: b.open ? stock(b).map((item) => ({ item, no: whyNot(item, b) })) : [],
      ready: this.api.ready(),
    };
  }
}
