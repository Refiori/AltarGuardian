const gameData = {
    day: 1,
    maxDays: 30,
    mana: 100,
    supplies: 50,
    fragments: 0,
    wallHealth: 100,
    maxWallHealth: 100,
    guardStrength: 40,
    isGameOver: false,
    isBusy: false,
    victory: false,
    actionCounts: {}, 
    upgrades: {
        wallLevel: 1,
        turrets: 0,
        manaRegen: 1
    },
    activeSpells: {
        shieldBoost: false,
        guardCall: false
    },
    difficulty: 'normal',
    bestDay: 0
};

const logElement = document.getElementById('game-log');
const sceneElement = document.getElementById('scene');
const guardSlots = document.querySelectorAll('.guard-slot');

// Уровень повреждения стен для картинки: 0 - целые, 3 - почти разрушены
function getWallDamageLevel(health) {
    if (health > 75) return 0;
    if (health > 50) return 1;
    if (health > 25) return 2;
    return 3;
}

// Сцена повторяет состояние игры: трещины по здоровью стен, стражники по силе
function updateScene() {
    sceneElement.dataset.damage = getWallDamageLevel(gameData.wallHealth);

    const guardCount = Math.min(guardSlots.length, 4 + Math.floor(gameData.guardStrength / 10));
    guardSlots.forEach((slot, i) => {
        slot.classList.toggle('hidden', i >= guardCount);
    });
}

// ===== Этап 3: анимации дневных действий =====
const fxTimers = {};

// Включает CSS-эффект на сцене (класс fx-*) и снимает его через time мс.
// Повторное нажатие перезапускает анимацию с начала.
function playSceneEffect(cls, time) {
    clearTimeout(fxTimers[cls]);
    sceneElement.classList.remove(cls);
    void sceneElement.getBoundingClientRect(); // заставляем браузер "забыть" прошлую анимацию
    sceneElement.classList.add(cls);
    fxTimers[cls] = setTimeout(() => sceneElement.classList.remove(cls), time);
}

// Всплывающая надпись над сценой (left/top в процентах)
function showFloatingText(text, kind, left, top) {
    const el = document.createElement('div');
    el.className = `float-fx float-${kind}`;
    el.textContent = text;
    el.style.left = left + '%';
    el.style.top = top + '%';
    el.addEventListener('animationend', () => el.remove());
    sceneElement.appendChild(el);
}

function playDayEffect(type, before) {
    switch (type) {
        case 'supply':
            sceneElement.dataset.supplyStarted = performance.now();
            playSceneEffect('fx-supply', 1700);
            showFloatingText('+'+(gameData.supplies-before.supplies)+' провизии', 'supply', 24, 72);
            break;
        case 'fortify': {
            const gain = gameData.wallHealth - before.wall;
            playSceneEffect('fx-fortify', 1500);
            showFloatingText(gain > 0 ? `+${gain} стенам` : 'Стены целы', 'fortify', 50, 48);
            break;
        }
        case 'train':
            playSceneEffect('fx-train', 1700);
            showFloatingText('+'+(gameData.guardStrength-before.guards)+' силы стражи', 'train', 50, 66);
            break;
        case 'rest': {
            const gain = gameData.mana - before.mana;
            playSceneEffect('fx-rest', 1700);
            showFloatingText(gain > 0 ? `+${gain} маны` : 'Мана полна', 'rest', 50, 38);
            break;
        }
    }
}

function updateUI() {
    updateForecast();
    document.getElementById('day-count').innerText = Math.min(gameData.day, gameData.maxDays);
    const daysDone = Math.min(gameData.day, gameData.maxDays + 1) - 1;
    document.getElementById('day-progress-fill').style.width = (daysDone / gameData.maxDays * 100) + '%';
    document.getElementById('mana-count').innerText = gameData.mana;
    document.getElementById('supplies-count').innerText = gameData.supplies;
    document.getElementById('fragments-count').innerText = gameData.fragments;
    document.getElementById('wall-health').innerText = `${gameData.wallHealth}/${gameData.maxWallHealth}`;
    document.getElementById('guard-strength').innerText = gameData.guardStrength;

    if (gameData.wallHealth <= 0) {
        document.getElementById('wall-health').innerText = 0;
    }

    updateScene();
}

// ===== Этап 9: Звук и музыка =====
let audioCtx;
document.addEventListener('pointerdown',()=>{const Context=window.AudioContext||window.webkitAudioContext;if(Context&&!audioCtx)audioCtx=new Context();audioCtx?.resume().catch(()=>{});},{once:true});

function playSound(freq, type = 'sine', duration = 0.1, volume = 0.1) {
    if(!audioCtx)return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
}

function playGameSound(event) {
    switch(event) {
        case 'click': playSound(440, 'sine', 0.1); break;
        case 'hit': playSound(150, 'square', 0.2, 0.2); break;
        case 'defend': playSound(880, 'sine', 0.3, 0.1); break;
        case 'gain': playSound(1200, 'sine', 0.2); break;
        case 'error': playSound(200, 'sawtooth', 0.3); break;
    }
}

function logMessage(message) {
    const p = document.createElement('p');
    p.innerText = `> ${message}`;
    logElement.appendChild(p);
    logElement.scrollTop = logElement.scrollHeight;
    if (message.includes("Недостаточно")) playGameSound('error');
    if (message.includes("успешно")) playGameSound('defend');
}

// ===== Этап 4: анимации ночи =====
const SVG_NS = 'http://www.w3.org/2000/svg';
const enemiesLayer = document.getElementById('enemies');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const rand = (min, max) => min + Math.random() * (max - min);

function svgEl(name, attrs = {}) {
    const el = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
}

function setActionsEnabled(enabled) {
    document.querySelectorAll('#action-panel .action-btn').forEach(btn => { btn.disabled = !enabled; });
    document.querySelectorAll('[data-stance]').forEach(btn=>{btn.disabled=!enabled;});
}

// ===== Этап 5: Типы врагов и боссы =====
const weatherTypes = {
    clear: {name:'Ясно',effect:'clear',cover:0,food:0,guard:1,mana:0,hint:'Хорошая видимость'},
    rain:  {name:'Ливень',effect:'rain',cover:.66,food:4,guard:1,mana:0,hint:'Сбор припасов −4'},
    fog:   {name:'Туман',effect:'fog',cover:.46,food:0,guard:.78,mana:0,hint:'Сила стражи −22%'},
    storm: {name:'Гроза',effect:'storm',cover:1,food:0,guard:1,mana:5,hint:'Щит расходует ещё 5 маны'},
    frost: {name:'Снег',effect:'frost',cover:.5,food:0,guard:1,mana:0,hint:'На ночь нужно ещё 3 провизии'}
};
const bestiary = {
    normal: {name:'Одноглаз',day:1,weight:1,wall:.58,color:'#a197ca',hint:'идёт на ворота'},
    runner: {name:'Бегун',day:1,weight:.92,wall:.45,color:'#e4ab75',speed:1.55,hint:'обходит часть укреплений'},
    goblin: {name:'Гоблин',day:2,weight:1,wall:.56,color:'#8baa61',hint:'утаскивает 3 провизии'},
    flyer:  {name:'Крылан',day:3,weight:.94,wall:.29,color:'#bb80bb',hint:'перелетает через стены'},
    armored:{name:'Латник',day:4,weight:1.12,wall:.64,color:'#a6bac6',hint:'сильнее обычного отряда'},
    wisp:   {name:'Блуждающий огонь',day:5,weight:1.01,wall:.40,color:'#72dedc',hint:'высасывает 6 маны из щита'},
    burrower:{name:'Норник',day:7,weight:.95,wall:.23,color:'#deaf6c',hint:'подкапывает основание стены'},
    colossus:{name:'Базальтовый голем',day:9,weight:1.16,wall:.63,color:'#bd8f79',hint:'оставляет 7 урона стенам даже при победе'},
    boss:   {name:'Владыка Пустоты',day:10,weight:1.30,wall:.51,color:'#df75c2',hint:'осада с эскортом'}
};
const stances = {
    rampart:{name:'Бастионы',hint:'Стены дают на 30% больше обороны',wall:1.30,guard:1,mana:0},
    sortie: {name:'Вылазка',hint:'Стража сильнее на 35%, стены слабее на 15%',wall:.85,guard:1.35,mana:0},
    ward:   {name:'Оберег',hint:'Ещё 10 маны за 24 обороны. Защищает от огней и удара голема',wall:1,guard:1,mana:10}
};
let stance='rampart';
let weatherBag=[], enemyBag=[], eventBag=[];
function shuffle(values){
    const order=values.slice();
    for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    return order;
}
function drawWeather(day){
    if(day===1)return 'clear';
    if(!weatherBag.length)weatherBag=shuffle(Object.keys(weatherTypes));
    if(weatherBag.length>1 && weatherBag.at(-1)===plannedWave.weather)weatherBag.unshift(weatherBag.pop());
    return weatherBag.pop();
}
function getEnemyType(day){
    if(day%10===0)return 'boss';
    const eligible=Object.keys(bestiary).filter(k=>k!=='boss'&&bestiary[k].day<=day);
    const debut=eligible.find(k=>bestiary[k].day===day && day>1);
    if(debut)return debut;
    if(!enemyBag.length)enemyBag=shuffle(eligible);
    return enemyBag.pop();
}
function getEnemyStats(type){return bestiary[type];}
function planWave(day){
    const type=getEnemyType(day);
    const allies=Object.keys(bestiary).filter(k=>k!=='boss'&&k!==type&&bestiary[k].day<=day);
    const escort=day>=6&&allies.length?allies[Math.floor(Math.random()*allies.length)]:null;
    return {type,escort,power:Math.round((43+day*2.8)*bestiary[type].weight+(escort?5:0)),
        wallFactor:escort ? .25*bestiary[escort].wall+.75*bestiary[type].wall:bestiary[type].wall,ritualSupport:0,caravanSupport:0,weather:drawWeather(day)};
}
function forecast(){
    const wave=plannedWave,weather=weatherTypes[wave.weather], tactic=stances[stance];
    const contains=type=>type===wave.type||type===wave.escort;
    const garrisonNeeds=Math.ceil(gameData.guardStrength/12)+(wave.weather==='frost'?3:0);
    const guards=Math.max(0,gameData.guardStrength-Math.max(0,garrisonNeeds-gameData.supplies)*2);
    const wardCost=stance==='ward'?10:0;
    const wardActive=stance==='ward'&&gameData.mana>=wardCost;
    const manaNeeds=Math.floor(wave.power*.08)+weather.mana+(contains('wisp')&&!wardActive?6:0);
    const shieldPaid=Math.min(manaNeeds,Math.max(0,gameData.mana-(wardActive?wardCost:0)));
    const defense=Math.floor(gameData.wallHealth*wave.wallFactor*tactic.wall+guards*weather.guard*tactic.guard+
        shieldPaid*.8+(wardActive?24:0)+gameData.upgrades.turrets*10+wave.caravanSupport+wave.ritualSupport);
    return {garrisonNeeds,wardActive,manaNeeds,shieldPaid,defense,
        wear:(contains('colossus')&&!wardActive?7:0)+(wave.type==='boss'?4:0),
        pillage:contains('goblin')?3:0};
}
function updateForecast(){
    const weather=weatherTypes[plannedWave.weather], stats=bestiary[plannedWave.type], f=forecast();
    document.getElementById('weather-name').textContent=weather.name;
    document.getElementById('weather-effect').textContent=weather.hint;
    document.getElementById('enemy-name').textContent=stats.name+(plannedWave.escort?' + '+bestiary[plannedWave.escort].name:'');
    document.getElementById('wave-info').textContent=stats.hint+(plannedWave.escort?' · '+bestiary[plannedWave.escort].hint:'');
    document.getElementById('power-stat').textContent=plannedWave.power;
    document.getElementById('defense-stat').textContent=f.defense;
    document.getElementById('stance-effect').textContent=stances[stance].hint+(stance==='ward'&&!f.wardActive?' · не хватает маны':'');
    document.querySelectorAll('[data-stance]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.stance===stance)));
    sceneElement.dataset.weather=plannedWave.weather;
    document.getElementById('masonry-cost').textContent=(22+8*(gameData.upgrades.wallLevel-1))+' материи';
}
function enemyShape(type) {
    return type === 'normal' ? '#enemy-shape' : `#enemy-${type}`;
}

function getEnemyCount(power) {
    return Math.max(2, Math.min(8, Math.round(power / 12)));
}

function puff(x, y, color, size) {
    const particle = svgEl('circle', { cx: x, cy: y, r: size, fill: color });
    particle.style.transformBox = 'fill-box';
    particle.style.transformOrigin = 'center';
    enemiesLayer.appendChild(particle);
    particle.animate(
        [{ transform: 'scale(1)', opacity: .85 }, { transform: 'scale(4)', opacity: 0 }],
        { duration: 500, easing: 'ease-out', fill: 'forwards' }
    ).onfinish = () => particle.remove();
}

async function sendWave({ type: leader, escort, power }) {
    const count = leader === 'boss' ? 4 : getEnemyCount(power);
    const enemies = [];
    for (let i = 0; i < count; i++) {
        const type=(escort && (leader==='boss'?i>0:i%3===2))?escort:leader;
        const stats=bestiary[type];
        const fromLeft = i % 2 === 0;
        const row = i >> 1;
        const x = fromLeft ? 230 + row * 28 : 570 - row * 28;
        const y = (type === 'flyer' ? 252 : 304) + (row % 3) * 10;

        const g = svgEl('g', { 'data-enemy': type, 'data-start': performance.now() + i * 90 });
        const body = svgEl('g', { class: 'enemy-body' });
        body.setAttribute('fill', stats.color);
        body.appendChild(svgEl('use', { href: enemyShape(type) }));
        g.appendChild(body);
        enemiesLayer.appendChild(g);

        const speedMult = stats.speed || 1;
        if (!reduceMotion) g.animate([
            { transform: `translate(${fromLeft ? -40 : 840}px, ${y}px)`, opacity: 0 },
            { transform: `translate(${x}px, ${y}px)`, opacity: 1 }
        ], { duration: 1300 / speedMult, delay: i * 90, easing: 'ease-out', fill: 'both' });

        enemies.push({ g, x, y, type, stats });
    }
    return wait(reduceMotion ? 300 : 1300 + (count - 1) * 90 + 150).then(() => enemies);
}

function dissolveEnemies(enemies, color) {
    enemies.forEach(e => {
        e.g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' });
        puff(e.x, e.y - 12, color, 5);
    });
}

function clearEnemies(enemies) {
    enemies.forEach(e => e.g.remove());
}

// Осколок материи летит к алтарю
function flyShard(fromX, fromY, delay) {
    const s = svgEl('polygon', {
        points: '0,-5 3.5,0 0,5 -3.5,0', fill: '#b88bff', stroke: '#efe3ff', 'stroke-width': .8
    });
    enemiesLayer.appendChild(s);
    s.animate([
        { transform: `translate(${fromX}px, ${fromY}px)`, opacity: 0 },
        { transform: `translate(${fromX}px, ${fromY - 14}px)`, opacity: 1, offset: .25 },
        { transform: 'translate(400px, 214px)', opacity: 0 }
    ], { duration: 900, delay, easing: 'ease-in', fill: 'both' }).onfinish = () => s.remove();
}

// Атака отбита: щит вспыхивает, кристалл бьёт молниями, враги рассыпаются
async function playDefense(enemies, onDone) {
    if (reduceMotion) { onDone(); await wait(300); clearEnemies(enemies); return; }

    playSceneEffect('fx-defend', 1300);
    await wait(250);

    enemies.forEach((e, i) => {
        const bolt = svgEl('line', { x1: 400, y1: 200, x2: e.x, y2: e.y - 14, class: 'bolt' });
        bolt.style.animationDelay = `${i * 60}ms`;
        enemiesLayer.appendChild(bolt);
        setTimeout(() => bolt.remove(), 700 + i * 60);
    });
    await wait(300 + enemies.length * 60);

    dissolveEnemies(enemies, '#8a4dff');
    for (let i = 0; i < 5; i++) {
        const e = enemies[i % enemies.length];
        flyShard(e.x, e.y - 8, 350 + i * 80);
    }

    await wait(1250);
    playSceneEffect('fx-gain', 900);
    showFloatingText('+5 материи', 'fragments', 50, 40);
    onDone();
    await wait(900);
    clearEnemies(enemies);
}

// Обломки стены
function debris(x, y, dir) {
    const d = svgEl('rect', { x: -2, y: -2, width: rand(3, 5), height: rand(3, 5), fill: '#7a768a' });
    enemiesLayer.appendChild(d);
    const dx = dir * rand(10, 34);
    d.animate([
        { transform: `translate(${x}px, ${y}px)`, opacity: 1 },
        { transform: `translate(${x + dx}px, ${y - rand(15, 35)}px)`, opacity: 1, offset: .4 },
        { transform: `translate(${x + dx * 1.6}px, ${y + rand(15, 30)}px)`, opacity: 0 }
    ], { duration: 750, easing: 'ease-in', fill: 'forwards' }).onfinish = () => d.remove();
}

// Оборона прорвана: удар по стенам, тряска, красная вспышка, обломки
async function playBreach(enemies, damage, onImpact) {
    if (reduceMotion) { onImpact(); await wait(300); clearEnemies(enemies); return; }

    playSceneEffect('fx-hit', 900);
    onImpact();
    showFloatingText(`-${damage} стенам`, 'damage', 50, 52);
    enemies.forEach(e => {
        const dir = e.x < 400 ? -1 : 1;
        for (let i = 0; i < 4; i++) debris(e.x, 288, dir);
    });

    await wait(450);
    dissolveEnemies(enemies, '#ff4d6d');
    await wait(900);
    clearEnemies(enemies);
}

function fireCaravanBolts(enemies) {
    enemies.forEach((enemy, i) => {
        const bolt = svgEl('line', {
            x1: i % 2 === 0 ? 240 : 560,
            y1: 150,
            x2: enemy.x,
            y2: enemy.y - 14,
            class: 'bolt caravan-bolt'
        });
        bolt.style.animationDelay = `${i * 55}ms`;
        enemiesLayer.appendChild(bolt);
        setTimeout(() => bolt.remove(), 450 + i * 55);
    });
}

// Утреннее событие разыгрывается перед обычным дневным действием.
const eventPanel = document.getElementById('morning-event');
const eventTitle = document.getElementById('event-title');
const eventOptions = document.getElementById('event-options');
const morningEvents = {
    refugees: {
        title:'Огни на переправе', description:'С той стороны реки пришли семьи каменщиков. За ночлег они готовы укрепить ворота.',
        choices:[
            {label:'Открыть амбары',detail:'8 провизии за ремонт 22 прочности.',cost:{resource:'supplies',amount:8},
                apply(){gameData.wallHealth=Math.min(gameData.maxWallHealth,gameData.wallHealth+22);}},
            {label:'Провести обоз в долину',detail:'Получить 5 провизии от старосты.',apply(){gameData.supplies+=5;}}
        ]
    },
    spring: {
        title:'Серебряный ключ',description:'В скале забил родник. Воду можно отвести к алтарю или в деревню.',
        choices:[
            {label:'Наполнить чашу алтаря',detail:'Восстановить 20 маны, до 100.',apply(){gameData.mana=Math.min(100,gameData.mana+20);}},
            {label:'Оросить огороды',detail:'Получить 16 провизии.',apply(){gameData.supplies+=16;}}
        ]
    },
    scouts: {
        title:'Дозор на перевале',description:'Следопыты нашли тропу, по которой подходит авангард. Есть время для одной засады.',
        choices:[
            {label:'Снарядить засаду',detail:'6 провизии за ослабление волны на 18.',cost:{resource:'supplies',amount:6},
                apply(){plannedWave.power=Math.max(1,plannedWave.power-18);}},
            {label:'Вернуть дозор в крепость',detail:'Два разведчика остаются в гарнизоне: +4 к силе стражи.',apply(){gameData.guardStrength+=4;}}
        ]
    },
    foundry: {
        title:'Ночная плавка',description:'В кузнице осталось место для последней отливки. Мастеру нужны осколки материи.',
        choices:[
            {label:'Отлить турель',detail:'15 материи за постоянные +10 к обороне.',cost:{resource:'fragments',amount:15},
                apply(){gameData.upgrades.turrets++;}},
            {label:'Продать руду',detail:'Получить 5 материи.',apply(){gameData.fragments+=5;}}
        ]
    },
    meteor: {
        title: 'Упавшая звезда',
        description: 'За стеной дымится кратер. Из трещин в камне пробивается фиолетовый свет.',
        choices: [
            {
                label: 'Собрать осколки',
                detail: '+8 материи. Ночью прилетят летуны: +25 к силе волны, учитывается половина прочности стен.',
                apply() {
                    gameData.fragments += 8;
                    plannedWave.type = 'flyer';
                    plannedWave.power += 25;
                    plannedWave.wallFactor = 0.5; plannedWave.escort=null;
                    sceneElement.dataset.event = 'meteor';
                    logMessage('Вы собрали 8 материи. Свет из кратера привлекает летунов.');
                }
            },
            {
                label: 'Запечатать кратер',
                detail: '−10 маны. Волна придёт в обычном составе.',
                cost: { resource: 'mana', amount: 10 },
                apply() {
                    sceneElement.dataset.event = 'meteor-sealed';
                    logMessage('Вы запечатали кратер за 10 маны. Свечение погасло.');
                }
            }
        ]
    },
    caravan: {
        title: 'Караван у ворот',
        description: 'Торговцы с возами ищут припасы для дороги и безопасное место для ночлега.',
        choices: [
            {
                label: 'Купить провизию',
                detail: '−5 материи, +24 провизии. Караван продолжит путь.',
                cost: { resource: 'fragments', amount: 5 },
                apply() {
                    gameData.supplies += 24;
                    delete sceneElement.dataset.event;
                    logMessage('Вы купили 24 провизии за 5 материи. Караван отправился дальше.');
                }
            },
            {
                label: 'Дать каравану ночлег',
                detail: '+12 к обороне этой ночью. Провизия останется у торговцев.',
                apply() {
                    plannedWave.caravanSupport = 12;
                    logMessage('Арбалетчики каравана помогут этой ночью. Оборона усилена на 12.');
                }
            }
        ]
    },
    omen: {
        title: 'Голос из алтаря',
        description: 'Кристалл шепчет сквозь утренний звон. В его глубине проступает чья-то тень.',
        choices: [
            {
                label: 'Вслушаться в кристалл',
                detail: '−5 маны. Видение раскрывает слабость врага: +12 обороны этой ночью.',
                cost: { resource: 'mana', amount: 5 },
                apply() {
                    const type = plannedWave.type;
                    plannedWave.ritualSupport=12;
                    document.getElementById('vision-enemy').setAttribute('href', enemyShape(type));
                    sceneElement.dataset.event = 'vision';
                    logMessage(`Алтарь показал, кто придёт ночью: ${getEnemyStats(type, gameData.day).name}.`);
                }
            },
            {
                label: 'Сберечь ману',
                detail: 'Кристалл затихнет. Разведка сообщит силу волны.',
                apply() {
                    delete sceneElement.dataset.event;
                    logMessage('Вы сберегли ману, и голос затих.');
                }
            }
        ]
    }
};

let plannedWave = planWave(gameData.day);
let lastMorningEvent;

function announceWave() {
    logMessage(`Разведка сообщает: следующая волна будет иметь силу ${plannedWave.power}.`);
}

function triggerRandomEvent() {
    const available = Object.keys(morningEvents).filter(type =>
        type !== lastMorningEvent && (type !== 'meteor' || plannedWave.type !== 'boss')
    );
    if(!eventBag.some(key=>available.includes(key)))eventBag=shuffle(Object.keys(morningEvents));
    const type=gameData.day===2?'meteor':eventBag.find(key=>available.includes(key));
    eventBag=eventBag.filter(key=>key!==type);
    const morningEvent = morningEvents[type];
    lastMorningEvent = type;
    sceneElement.dataset.event = type;
    eventTitle.textContent = morningEvent.title;
    document.getElementById('event-description').textContent = morningEvent.description;

    eventOptions.replaceChildren();
    for (const choice of morningEvent.choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'action-btn event-choice';
        const { cost } = choice;
        button.disabled = Boolean(cost && gameData[cost.resource] < cost.amount);
        const label = document.createElement('strong');
        label.textContent = choice.label;
        const detail = document.createElement('span');
        detail.textContent = button.disabled ? `${choice.detail} Недостаточно ресурсов.` : choice.detail;
        button.append(label, detail);
        button.addEventListener('click', () => {
            if (eventPanel.hidden) return;
            if (cost) gameData[cost.resource] -= cost.amount;
            choice.apply();
            eventPanel.hidden = true;
            logElement.hidden = false;
            announceWave();
            updateUI();
            gameData.isBusy = false;
            setActionsEnabled(true);
            document.querySelector('#action-panel .action-btn').focus();
        });
        eventOptions.appendChild(button);
    }
    logMessage(`Утреннее событие: ${morningEvent.title}.`);
    eventPanel.hidden = false;
    logElement.hidden = true;
    eventTitle.focus();
}

// ===== Этап 6: Приказы во время ночи =====
async function handleNightOrder(orderType) {
    if (gameData.isBusy || gameData.isGameOver) return;

    const orders = {
        shield: { cost: 20, msg: "Щит усилен! Урон по стенам снижен." },
        guards: { cost: 15, msg: "Призыв подкрепления! Сила стражи временно выросла." },
        attack: { cost: 25, msg: "Фокусированная атака! Враги уничтожаются быстрее." }
    };

    const order = orders[orderType];
    if (gameData.mana < order.cost) {
        logMessage("Недостаточно маны для приказа!");
        return;
    }

    gameData.mana -= order.cost;
    logMessage(`Приказ: ${order.msg} (-${order.cost} маны)`);
    updateUI();
    
    if (orderType === 'shield') gameData.activeSpells.shieldBoost = true;
    if (orderType === 'guards') gameData.activeSpells.guardCall = true;
}

// ===== Этап 8: Сохранения и сложность =====
function saveGame() {
    localStorage.setItem('altarGuardianSave', JSON.stringify(gameData));
}

function loadGame() {
    const saved = localStorage.getItem('altarGuardianSave');
    if (saved) {
        const data = JSON.parse(saved);
        Object.assign(gameData, data);
        logMessage("Прогресс загружен из сохранения.");
    }
}

function setDifficulty(level) {
    gameData.difficulty = level;
    logMessage(`Сложность установлена: ${level}`);
}
// ===== Этап 10: Живые стражники =====
const NAMES = ["Альрик", "Борн", "Седрик", "Дорн", "Элвин", "Фредерик", "Гаррет", "Холт"];
const CLASSES = {
    Warrior: { bonus: 2, desc: "Бонус к силе" },
    Archer: { bonus: 1, desc: "Бонус к точности" },
    Mage: { bonus: 1.5, desc: "Бонус к магии" }
};

function generateGuards(count) {
    const guards = [];
    for(let i = 0; i < count; i++) {
        guards.push({
            name: NAMES[Math.floor(Math.random() * NAMES.length)],
            class: Object.keys(CLASSES)[Math.floor(Math.random() * 3)],
            level: 1,
            xp: 0,
            strength: 10
        });
    }
    return guards;
}

// Интеграция в gameData
gameData.guards = generateGuards(4);
gameData.guardStrength = gameData.guards.reduce((sum, g) => sum + g.strength, 0);

function updateGuardStrength() {
    gameData.guardStrength = gameData.guards.reduce((sum, g) => sum + g.strength, 0);
    updateUI();
}

const endScreen = document.getElementById('end-screen');

async function showEnding(win) {
    // Сцена: победа - рассвет и лучи, поражение - разрушенный алтарь
    sceneElement.classList.add(win ? 'is-victory' : 'is-defeat');
    showFloatingText(win ? 'Победа!' : 'Алтарь пал', win ? 'day' : 'damage', 50, 30);
    await wait(reduceMotion ? 300 : 2200);

    const daysHeld = win ? gameData.maxDays : Math.max(0, gameData.day - 1);
    document.getElementById('end-title').innerText = win ? 'Победа!' : 'Алтарь пал';
    document.getElementById('end-text').innerText = win
        ? `Вы выстояли все ${gameData.maxDays} дней, и рассвет прогнал тьму Пустоты.`
        : 'Волна из Пустоты прорвала оборону и разрушила алтарь.';
    document.getElementById('end-stats').innerHTML = [
        ['Дней обороны', `${daysHeld} / ${gameData.maxDays}`],
        ['Материя', gameData.fragments],
        ['Сила стражи', gameData.guardStrength]
    ].map(([label, value]) => `<div class="stat"><span>${value}</span>${label}</div>`).join('');

    endScreen.classList.toggle('defeat', !win);
    endScreen.classList.add('visible');
    endScreen.setAttribute('aria-hidden', 'false');
}

const game = {
    handleAction(type) {
        if (gameData.isGameOver || gameData.victory || gameData.isBusy) return;

        // ===== Этап 2: Баланс и стоимость действий =====
        const actionCosts = {
            supply: { mana: 0, supplies: 0, fragments: 0 },
            fortify: { mana: 15, supplies: 0, fragments: 0 },
            train: { mana: 10, supplies: 5, fragments: 0 },
            rest: { mana: 0, supplies: 0, fragments: 0 },
            upgradeWall: { mana: 0, supplies: 0, fragments: 22 + 8 * (gameData.upgrades.wallLevel-1) },
            buildTurret: { mana: 0, supplies: 0, fragments: 25 }
        };

        const cost = actionCosts[type] || { mana: 0, supplies: 0, fragments: 0 };
        if (gameData.mana < (cost.mana || 0) || 
            gameData.supplies < (cost.supplies || 0) || 
            gameData.fragments < (cost.fragments || 0)) {
            logMessage("Недостаточно ресурсов для этого действия!");
            return;
        }

        // Списание стоимости
        gameData.mana -= (cost.mana || 0);
        gameData.supplies -= (cost.supplies || 0);
        gameData.fragments -= (cost.fragments || 0);

        // Эффект убывания (Diminishing Returns) - только для базовых действий
        let multiplier = 1;
        if (['supply', 'fortify', 'train', 'rest'].includes(type)) {
            gameData.actionCounts[type] = (gameData.actionCounts[type] || 0) + 1;
            multiplier = Math.max(0.3, 1 - (gameData.actionCounts[type] - 1) * 0.2);
        }

        // Пока идут день и ночь, новые действия недоступны
        gameData.isBusy = true;
        setActionsEnabled(false);

        let actionMessage = "";
        const before = { wall: gameData.wallHealth, mana: gameData.mana, supplies:gameData.supplies, guards:gameData.guardStrength };

        switch(type) {
            case 'supply':
                const sGain = Math.max(4,Math.floor(24 * multiplier)-weatherTypes[plannedWave.weather].food);
                gameData.supplies += sGain;
                actionMessage = `Вы собрали припасы (+${sGain} Supplies). Эффективность: ${Math.round(multiplier * 100)}%`;
                break;
            case 'fortify':
                const fGain = Math.floor(20 * multiplier);
                gameData.wallHealth = Math.min(gameData.maxWallHealth, gameData.wallHealth + fGain);
                actionMessage = `Вы укрепили стены (+${fGain} Wall Health). Эффективность: ${Math.round(multiplier * 100)}%`;
                break;
            case 'train':
                const tGain = Math.floor(10 * multiplier);
                gameData.guardStrength += tGain;
                actionMessage = `Стражники стали опытнее (+${tGain} Guard Strength). Эффективность: ${Math.round(multiplier * 100)}%`;
                break;
            case 'rest':
                const rGain = Math.floor(30 * multiplier);
                gameData.mana = Math.min(100, gameData.mana + rGain);
                actionMessage = `Вы отдохнули и восстановили ману (+${rGain} Mana). Эффективность: ${Math.round(multiplier * 100)}%`;
                break;
            case 'upgradeWall':
                gameData.upgrades.wallLevel++;
                gameData.maxWallHealth += 16;
                gameData.wallHealth += 16;
                actionMessage = `Стены усилены до уровня ${gameData.upgrades.wallLevel}! Макс. здоровье: ${gameData.maxWallHealth}`;
                break;
            case 'buildTurret':
                gameData.upgrades.turrets++;
                actionMessage = `Построена магическая турель! Всего турелей: ${gameData.upgrades.turrets}. Оборона усилена.`;
                break;
            default:
                actionMessage = "Вы потратили время впустую.";
        }

        logMessage(actionMessage);
        updateUI();
        playDayEffect(type, before);

        // После каждого действия запускается фаза ночи (ждём, пока доиграет анимация дня)
        setTimeout(() => this.nightPhase(), 1800);
    },

    async nightPhase() {
        if (gameData.isGameOver || gameData.victory) return;

        logMessage("--- Ночь наступила ---");
        sceneElement.classList.add('is-night');
        showFloatingText('Ночь', 'night', 50, 30);

        const enemyPower=plannedWave.power;
        const {garrisonNeeds,wardActive,shieldPaid,defense,wear,pillage}=forecast();
        const shortage=Math.max(0,garrisonNeeds-gameData.supplies);
        gameData.guardStrength=Math.max(0,gameData.guardStrength-2*shortage);
        gameData.supplies=Math.max(0,gameData.supplies-garrisonNeeds-pillage);
        gameData.mana-=shieldPaid+(wardActive?stances.ward.mana:0);
        if(shortage)logMessage(`Стражники голодают. Не хватило ${shortage} провизии.`);
        const caravanSupport=plannedWave.caravanSupport;
        logMessage(`Прибыла волна из Пустоты (Сила: ${enemyPower}). Ваша оборона: ${defense}`);

        // Враги подбегают к стенам
        const enemies = await sendWave(plannedWave);
        if (caravanSupport && enemies.length) {
            fireCaravanBolts(enemies);
            await wait(450);
        }

        const damage=Math.max(0,Math.ceil((enemyPower-defense)*.65))+wear;
        if (!damage) {
            logMessage("Вы успешно отразили атаку!");
            gameData.fragments += 5;
            logMessage("Вы нашли 5 фрагментов среди обломков.");
            await playDefense(enemies, updateUI);
        } else {
            if(defense>=enemyPower)gameData.fragments+=5;
            gameData.wallHealth -= damage;
            logMessage(`Стены повреждены! Получено урона: ${damage}`);

            if (gameData.wallHealth <= 0) {
                gameData.wallHealth = 0;
                gameData.isGameOver = true;
                logMessage("Ваш алтарь был разрушен. Игра окончена.");
            }
            await playBreach(enemies, damage, updateUI);
        }

        updateUI();
        sceneElement.classList.remove('is-night');
        delete sceneElement.dataset.event;

        if (!gameData.isGameOver && !gameData.victory) {
            gameData.day += 1;
            if (gameData.day > gameData.maxDays) {
                gameData.victory = true;
                logMessage("Вы выстояли все 30 дней! Вы победили!");
            } else {
                // Длительная кампания требует смены приёмов, но прошлые сборы не истощают землю навсегда.
                for(const key in gameData.actionCounts)gameData.actionCounts[key]=Math.max(0,gameData.actionCounts[key]-.65);
                plannedWave = planWave(gameData.day);
                logMessage(`--- День ${gameData.day} --- Наступил новый день.`);
                showFloatingText(`День ${gameData.day}`, 'day', 50, 30);
                updateUI();
                if (gameData.day === 2 || gameData.day%4 === 0 || Math.random() < 0.27) {
                    triggerRandomEvent();
                    return;
                }
                announceWave();
            }
        }

        // Ночь закончилась: снова можно действовать (если игра не окончена)
        gameData.isBusy = false;
        setActionsEnabled(!gameData.isGameOver && !gameData.victory);

        if (gameData.isGameOver) await showEnding(false);
        else if (gameData.victory) await showEnding(true);
    }
};

// Инициализация
document.querySelectorAll('[data-stance]').forEach(button=>button.addEventListener('click',()=>{
    if(gameData.isBusy||gameData.isGameOver||gameData.victory)return;
    stance=button.dataset.stance;
    updateForecast();
}));
logMessage("Добро пожаловать в Хранителя Алтаря...");
updateUI();
