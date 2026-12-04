import { applyTreatment } from './simulation.mjs';
import { bodyParts, canTreat, woundLabels } from './wounds.mjs';

export function createHealthCard(dialog, getGame, onChange) {
  const partMap = dialog.querySelector('#body-map');
  const partLabel = dialog.querySelector('#wound-part');
  const list = dialog.querySelector('#wound-list');
  const feedback = dialog.querySelector('#health-feedback');
  const overview = dialog.querySelector('#health-overview');
  let selected = 'torso';
  const buttons = Object.entries(bodyParts).map(([part, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `body-part ${part}`;
    button.dataset.part = part;
    button.title = label;
    button.addEventListener('click', () => {
      selected = part;
      feedback.textContent = '';
      render();
    });
    partMap.append(button);
    return button;
  });

  function treatment(wound, key, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = label;
    button.disabled = !canTreat(getGame(), wound, key);
    button.addEventListener('click', () => {
      const game = getGame();
      applyTreatment(game, wound, key);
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
      `Тепло ${Math.round(player.warmth)}% · Намокание ${Math.round(player.wetness)}%`,
      `Здоровье ${Math.round(health)} из 100`,
      infection
        ? `Заражение · ${bodyParts[infection.part].toLowerCase()}`
        : 'Симптомов заражения нет',
    ].join(' · ');
    for (const button of buttons) {
      const { part } = button.dataset;
      const count = wounds.filter((wound) => wound.part === part).length;
      button.classList.toggle('injured', count > 0);
      button.setAttribute('aria-pressed', String(selected === part));
      button.setAttribute(
        'aria-label',
        count ? `${bodyParts[part]} · Повреждения ${count}` : bodyParts[part],
      );
      button.textContent = count || '';
    }
    partLabel.textContent = bodyParts[selected];
    const cards = wounds
      .filter((wound) => wound.part === selected)
      .map((wound) => {
        const card = document.createElement('article');
        const heading = document.createElement('h4');
        heading.textContent = woundLabels[wound.type];
        const status = document.createElement('p');
        const statuses = [wound.bandaged ? 'Забинтовано' : 'Без повязки'];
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
  return function open() {
    selected = getGame().player.wounds.at(-1)?.part ?? 'torso';
    feedback.textContent = '';
    render();
    dialog.showModal();
    dialog.querySelector('#close-health').focus();
  };
}
