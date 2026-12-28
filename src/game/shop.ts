import { ABILITIES } from './abilities';
import { GUNS } from './guns';
import { REVIVE_TIME } from './downed';
import type { AbilityType, GunKind, ZombieKind } from '../types';

/*
 * Horde's shop: damage, kills, getting people up and clearing waves earn points, to spend in the breaks.
 * Points are each player's own, kept by their client for the round (hordeShop.ts). The free heal and ammo
 * between waves stay, so the shop is a bonus rather than a tax. What's here is only the numbers and rules.
 */

/** Damage for one point */
export const DAMAGE_PER_POINT = 10;
const KILL_POINTS: Record<ZombieKind, number> = { walker: 10, runner: 12, brute: 30, spitter: 25, boss: 100 };
export const REVIVE_POINTS = 50;

export const killPoints = (kind: ZombieKind | undefined): number => KILL_POINTS[kind ?? 'walker'] ?? KILL_POINTS.walker;
/** For everyone, once wave `wave` is cleared */
export const wavePoints = (wave: number): number => 50 + 10 * Math.max(1, wave);

/** Damage a full set of armour plates soaks up before any of it reaches your health */
export const ARMOUR = 50;
/** Seconds to get someone up with a field kit */
export const QUICK_REVIVE = REVIVE_TIME / 2;

type BuyableAbility = Extract<AbilityType, 'medkit' | 'shield' | 'grenade' | 'molotov' | 'mine' | 'turret'>;
type BuyableGun = Exclude<GunKind, 'rifle'>;
export type ShopItemId = BuyableAbility | BuyableGun | 'armour' | 'kit';

export interface ShopItem {
  id: ShopItemId;
  section: 'gear' | 'gun' | 'ability';
  name: string;
  icon: string;
  description: string;
  price: number;
}

const gun = (id: BuyableGun, price: number): ShopItem =>
  ({ id, section: 'gun', name: GUNS[id].name, icon: GUNS[id].icon, description: `${GUNS[id].mag + GUNS[id].reserve} rounds`, price });
const ability = (id: BuyableAbility, price: number): ShopItem =>
  ({ id, section: 'ability', name: ABILITIES[id].name, icon: ABILITIES[id].icon, description: `${ABILITIES[id].description} · ${ABILITIES[id].uses} use${ABILITIES[id].uses === 1 ? '' : 's'}`, price });

export const SHOP: ShopItem[] = [
  { id: 'armour', section: 'gear', name: 'Armour', icon: '🦺', description: `Soaks up ${ARMOUR} damage, until it's used up`, price: 100 },
  { id: 'kit', section: 'gear', name: 'Field kit', icon: '⛑️', description: 'Get teammates up twice as fast, all round', price: 150 },
  gun('deagle', 150),
  gun('shotgun', 200),
  gun('sniper', 300),
  ability('medkit', 75),
  ability('grenade', 75),
  ability('shield', 75),
  ability('molotov', 100),
  ability('mine', 100),
  ability('turret', 200),
];

/** What decides whether something can be bought */
export interface Buyer {
  points: number;
  /** Between waves, on our feet */
  open: boolean;
  armour: number;
  kit: boolean;
  /** The picked-up gun we hold */
  gun: GunKind | null;
  abilitySlotFree: boolean;
  /** What the mode allows */
  guns: boolean;
  abilities: boolean;
}

/** What the mode has for sale */
export const stock = (b: Pick<Buyer, 'guns' | 'abilities'>): ShopItem[] =>
  SHOP.filter((i) => (i.section === 'gun' ? b.guns : i.section === 'ability' ? b.abilities : true));

/** Why `item` can't be bought right now, in a few words, or null if it can */
export function whyNot(item: ShopItem, b: Buyer): string | null {
  if (!b.open) return 'Closed';
  if (item.section === 'gun' && !b.guns) return 'Not in this mode';
  if (item.section === 'ability' && !b.abilities) return 'Not in this mode';
  if (item.id === 'armour' && b.armour >= ARMOUR) return 'Full';
  if (item.id === 'kit' && b.kit) return 'Owned';
  if (item.section === 'gun' && b.gun === item.id) return 'Owned';
  if (item.section === 'ability' && !b.abilitySlotFree) return 'Slots full';
  return b.points < item.price ? `${item.price - b.points} short` : null;
}
