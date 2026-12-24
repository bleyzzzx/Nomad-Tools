// Дары Бездны: выбор одного усиления после каждой зачищенной волны.
export const PERKS = [
  {
    id: 'wrath',
    name: 'ЯРОСТЬ БЕЗДНЫ',
    icon: '✶',
    desc: 'Урон всего оружия +15%',
    apply(ctx) {
      ctx.enemies.damageMul *= 1.15;
    },
  },
  {
    id: 'swift',
    name: 'ЛЁГКИЙ ШАГ',
    icon: '≫',
    desc: 'Скорость бега +8%',
    apply(ctx) {
      ctx.player.speedMul *= 1.08;
    },
  },
  {
    id: 'blink',
    name: 'ПРОРЫВ ТКАНИ',
    icon: '⟫',
    desc: 'Перезарядка рывка −18%',
    apply(ctx) {
      ctx.player.dashCdMul = Math.max(0.4, ctx.player.dashCdMul * 0.82);
    },
  },
  {
    id: 'flesh',
    name: 'ПЛОТЬ ИЗ ПЕПЛА',
    icon: '♥',
    desc: 'Максимум здоровья +20 и лечение на 20',
    apply(ctx) {
      ctx.player.bonusHp += 20;
      ctx.player.heal(20);
    },
  },
  {
    id: 'bone',
    name: 'КОСТЯНОЙ ПАНЦИРЬ',
    icon: '◆',
    desc: 'Максимум брони +20 и +35 брони сразу',
    apply(ctx) {
      ctx.player.bonusArmor += 20;
      ctx.player.addArmor(35);
    },
  },
  {
    id: 'communion',
    name: 'ПРИЧАСТИЕ',
    icon: '†',
    desc: '6% нанесённого урона возвращается в здоровье',
    apply(ctx) {
      ctx.enemies.lifesteal += 0.06;
    },
  },
  {
    id: 'tempo',
    name: 'БЕЗУМНЫЙ ТЕМП',
    icon: '⌁',
    desc: 'Скорострельность +12%',
    apply(ctx) {
      ctx.weapons.cooldownMul *= 1.12;
    },
  },
  {
    id: 'cache',
    name: 'ЗАПАС БЕЗДНЫ',
    icon: '▣',
    desc: '+18 картечи и +45 серы',
    apply(ctx) {
      ctx.weapons.addAmmo('shells', 18);
      ctx.weapons.addAmmo('cells', 45);
    },
  },
];

export function rollPerks(count = 3) {
  const pool = PERKS.slice();
  const out = [];
  while (out.length < count && pool.length) {
    const i = (Math.random() * pool.length) | 0;
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}
