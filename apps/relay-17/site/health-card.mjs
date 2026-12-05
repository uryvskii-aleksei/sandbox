import { applyTreatment, useItem } from './simulation.mjs';
import { items } from './items.mjs';
import { bodyParts, canTreat, woundLabels } from './wounds.mjs';

export function createHealthCard(dialog, getGame, onChange) {
  const partMap = dialog.querySelector('#body-map');
  const partLabel = dialog.querySelector('#wound-part');
  const list = dialog.querySelector('#wound-list');
  const feedback = dialog.querySelector('#health-feedback');
  const overview = dialog.querySelector('#health-overview');
  let selected = 'torso';
  let lastView = '';
  const buttons = [...partMap.querySelectorAll('[data-part]')];
  for (const button of buttons) {
    button.addEventListener('click', () => {
      selected = button.dataset.part;
      feedback.textContent = '';
      render();
    });
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selected = button.dataset.part;
        render();
      }
    });
  }
  dialog.querySelector('#treat-poison').addEventListener('click', () => {
    const game = getGame();
    useItem(game, 'charcoal');
    render();
    onChange();
  });
  function treatment(wound, key, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = label;
    button.disabled = !canTreat(getGame(), wound, key);
    button.addEventListener('click', () => {
      const game = getGame();
      const current = game.player.wounds.find(
        (w) =>
          w.part === wound.part &&
          w.type === wound.type &&
          w.bleedingUntil === wound.bleedingUntil &&
          w.bandaged === wound.bandaged,
      );
      if (current) applyTreatment(game, current, key);
      feedback.textContent = game.log.at(-1).text;
      render();
      onChange();
      buttons.find(({ dataset }) => dataset.part === selected).focus();
    });
    return button;
  }

  function render() {
    const game = getGame();
    const { player, elapsed, inventory } = game;
    const { health, wounds, infection } = player;
    overview.textContent = [
      `Усталость ${Math.round(player.fatigue)}%`,
      `Тепло ${Math.round(player.warmth)}%`,
      items[game.equipment.under].label +
        ' · ' +
        items[game.equipment.coat].label +
        ' · намокание ' +
        Math.round(player.wetness) +
        '%',
      `Здоровье ${Math.round(health)} из 100`,
    ].join(' · ');
    const infectionText = dialog.querySelector('#health-infection');
    infectionText.textContent = infection
      ? `⚠ Зомби-инфекция · ${bodyParts[infection.part]}`
      : 'Признаков зомби-инфекции нет';
    infectionText.classList.toggle('confirmed', Boolean(infection));
    dialog.querySelector('#health-poison').hidden = !player.foodPoisoned;
    const pills = dialog.querySelector('#treat-poison');
    pills.disabled = !inventory.charcoal;
    pills.textContent = inventory.charcoal
      ? `Принять таблетки · ${inventory.charcoal}`
      : 'Таблеток в рюкзаке нет';
    const signature = JSON.stringify([
      selected,
      infection?.part,
      wounds.map((w) => [w, elapsed < w.bleedingUntil]),
      inventory.med,
      inventory.medkit,
      inventory.sterileBandage,
      inventory.antiseptic,
    ]);
    if (signature === lastView) return;
    lastView = signature;
    const summaries = [];
    for (const button of buttons) {
      const { part } = button.dataset;
      const local = wounds.filter((w) => w.part === part);
      const types = [...new Set(local.map((w) => woundLabels[w.type]))].join(', ');
      const infected = infection?.part === part;
      button.classList.toggle('injured', Boolean(local.length));
      button.classList.toggle('infected', infected);
      button.setAttribute('aria-pressed', String(part === selected));
      button.setAttribute(
        'aria-label',
        [bodyParts[part], types, infected && 'Зомби-инфекция'].filter(Boolean).join(' · '),
      );
      button.querySelector('text').textContent = infected
        ? '!'
        : local.length
          ? local.every((w) => w.bandaged)
            ? '+'
            : local.some((w) => w.type === 'bite')
              ? 'У'
              : local.some((w) => w.type === 'cut')
                ? 'П'
                : 'Ц'
          : '';
      if (local.length) summaries.push(bodyParts[part] + ' · ' + types);
    }
    dialog.querySelector('#injury-key').textContent = summaries.join('\n') || 'Повреждений нет';
    partLabel.textContent = bodyParts[selected];
    const cards = wounds
      .filter((wound) => wound.part === selected)
      .map((wound) => {
        const card = document.createElement('article');
        const heading = document.createElement('h4');
        heading.textContent = woundLabels[wound.type];
        const status = document.createElement('p');
        const statuses = [wound.bandaged ? 'Забинтовано' : 'Без повязки'];
        if (wound.bandaged && wound.sterile) statuses.push('Стерильная повязка');
        if (!wound.bandaged && elapsed < wound.bleedingUntil) statuses.push('Кровотечение');
        if (wound.inflamed) statuses.push('Воспаление');
        else if (wound.clean) statuses.push('Обработано');
        if (wound.type === 'bite' && !wound.clean && !infection) statuses.push('Риск заражения');
        if (wound.part.endsWith('Leg')) statuses.push('Хромота', 'Бег медленнее');
        if (wound.part.endsWith('Arm')) statuses.push('Удары слабее', 'Перелезание медленнее');
        status.textContent = statuses.join(' · ');
        const actions = document.createElement('div');
        actions.className = 'wound-actions';
        if (wound.bandaged) actions.append(treatment(wound, 'unbandage', 'Снять повязку'));
        else {
          actions.append(treatment(wound, 'antiseptic', `Обработать · ${inventory.antiseptic}`));
          const dressing = inventory.med || !inventory.medkit ? 'med' : 'medkit';
          actions.append(treatment(wound, dressing, `Перевязать · ${inventory[dressing]}`));
          if (inventory.sterileBandage)
            actions.append(
              treatment(wound, 'sterileBandage', `Стерильный бинт · ${inventory.sterileBandage}`),
            );
        }
        card.append(heading, status, actions);
        return card;
      });
    if (!cards.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Повреждений нет.';
      cards.push(empty);
    }
    list.replaceChildren(...cards);
  }

  dialog.querySelector('#close-health').addEventListener('click', () => dialog.close());
  return {
    render,
    open() {
      selected =
        getGame().player.infection?.part ?? getGame().player.wounds.at(-1)?.part ?? 'torso';
      lastView = '';
      feedback.textContent = '';
      render();
      dialog.showModal();
      dialog.querySelector('#close-health').focus();
    },
  };
}
