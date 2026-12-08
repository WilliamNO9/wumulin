"use strict";

const $ = (id) => document.getElementById(id);
const roles = {
  seer:{name:"预言家", detail:"每个夜晚查验一人，得知对方所属阵营。", path:'<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v2m0 16v2"/>'},
  wolf:{name:"狼人", detail:"你知道狼队友的身份。每晚与狼队选择一名袭击目标。", path:'<path d="m4 3 5 4h6l5-4 1 10-4 5-5 3-5-3-4-5 1-10Z"/><path d="m7 11 3 1m7-1-3 1m-4 4 2 2 2-2"/>'},
  witch:{name:"女巫", detail:"得知狼人的袭击对象。你有一瓶解药和一瓶毒药，每夜至多用一瓶。", path:'<path d="M9 3h6m-5 0v6l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M7 14h10"/><path d="M10 17h3"/>'},
  guard:{name:"守卫", detail:"每晚保护一人免受狼人袭击，可守护自己。不能连续守护同一人。", path:'<path d="m12 3 7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Z"/><path d="M12 8v7m-3.5-3.5h7"/>'},
  villager:{name:"村民", detail:"夜晚休息，白天通过发言、票型和其他线索推断狼人。", path:'<path d="m3 11 9-7 9 7v9H3v-9Z"/><path d="M9 20v-6h6v6"/>'},
  random:{name:"随机身份", detail:"开始后从九张身份牌中随机抽取一张。", path:'<path d="m7 4 11 3-4 14-11-3 4-14Z"/><path d="M10 10c1-3 5-1 3 1l-2 2m-1 3h.01"/>'}
};
const roster = ["你","林渡","艾琳","洛克","玛拉","诺尔","奥森","米娅","索菲"];
const roleDeck = ["wolf","wolf","seer","witch","guard","villager","villager","villager","villager"];
const nightSteps = ["wolf","seer","guard","witch"];
let game;
let tab = "public";

function icon(path, size) {
  return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size +
    '" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
}

function shuffle(values) {
  const all = [...values];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

function label(index) {
  return (index + 1) + " 号" + (index === 0 ? "玩家（你）" : roster[index]);
}

function side(role) {
  return role === "wolf" ? "wolf" : "village";
}

function faction(team) {
  return team === "wolf" ? "狼人阵营" : "好人阵营";
}

function record(message, {title = "", privateNote = false, result = false} = {}) {
  const stage = game.phase === "ready" ? "序幕" : "第 " + game.day + (game.phase === "night" ? " 夜" : " 天");
  (privateNote ? game.notes : game.events).push({message, title, stage, result});
}

function reset() {
  game = {phase:"ready", day:1, players:roster.map((name, index) => ({name, index, alive:true})), events:[], notes:[]};
  tab = "public";
  record("这是一个九人村庄。身份只在开局后分配，出局玩家可继续旁观。", {title:"主持人"});
  record("选择想扮演的身份，或使用随机身份。", {title:"开局提示"});
  render();
}

function start() {
  const deck = shuffle(roleDeck);
  const chosen = $("role-choice").value;
  if (chosen !== "random") {
    const found = deck.indexOf(chosen);
    [deck[0], deck[found]] = [deck[found], deck[0]];
  }
  game.players = game.players.map((player, index) => ({
    ...player, role:deck[index], known:new Map(), bias:roster.map(() => Math.random() * 2.5)
  }));
  Object.assign(game, {heal:true, poison:true, lastGuard:-1, rounds:[], suspicion:Array(roster.length).fill(0)});
  game.phase = "night";
  record("你获得了「" + roles[deck[0]].name + "」身份。", {title:"身份", privateNote:true});
  if (deck[0] === "wolf") {
    const partner = game.players.find((person) => person.index !== 0 && person.role === "wolf");
    record(label(partner.index) + "是你的狼队友。", {title:"狼队", privateNote:true});
  }
  beginNight();
}

function living() {
  return game.players.filter((player) => player.alive);
}

function beginNight() {
  game.phase = "night";
  game.step = 0;
  game.mode = null;
  game.selected = null;
  game.night = {attack:null, defend:null, healed:false, poison:null};
  record("夜幕降临，村庄熄灯。", {title:"主持人"});
  progressNight();
}

function nightOptions(role) {
  const you = game.players[0];
  switch (role) {
    case "wolf": return living().filter((player) => player.role !== "wolf");
    case "seer": return living().filter((player) => player.index !== 0 && !you.known.has(player.index));
    case "guard": return living().filter((player) => player.index !== game.lastGuard);
    case "witch": return game.mode === "poison" ? living() : [];
    default: return [];
  }
}

function voteWeight(voter, target) {
  const known = voter.known.get(target.index);
  if (voter.role === "seer" && known) return known === "wolf" ? 20 : -9;
  if (voter.role === "wolf" && target.role === "wolf") return -12;
  const previous = game.rounds.at(-1)?.votes.find((vote) => vote.voter === target.index);
  const defensive = previous?.target === voter.index ? 1.15 : 0;
  return defensive + voter.bias[target.index] + game.suspicion[target.index] * .66;
}

function preferred(voter, options) {
  return options.reduce((best, candidate) => !best || voteWeight(voter, candidate) > voteWeight(voter, best) ? candidate : best, null);
}

function botNight(role) {
  const actor = living().find((player) => player.role === role);
  if (!actor) return;
  if (role === "wolf") {
    const targets = shuffle(living().filter((player) => player.role !== "wolf"));
    const danger = (player) => game.suspicion[player.index] * -.2 +
      (game.claimedSeer === player.index ? 4 : 0) + actor.bias[player.index];
    game.night.attack = targets.reduce((best, player) => danger(player) > danger(best) ? player : best).index;
  } else if (role === "seer") {
    const candidates = living().filter((player) => player.index !== actor.index && !actor.known.has(player.index));
    const target = preferred(actor, candidates);
    if (target) actor.known.set(target.index, side(target.role));
  } else if (role === "guard") {
    const candidates = living().filter((player) => player.index !== game.lastGuard);
    const target = candidates.find((player) => player.index === game.claimedSeer) || shuffle(candidates)[0];
    game.lastGuard = target.index;
    game.night.defend = target.index;
  } else {
    const attack = game.night.attack;
    const target = game.players[attack];
    if (game.heal && attack !== game.night.defend && (attack === actor.index || game.day > 1 || target?.index === game.claimedSeer)) {
      game.night.healed = true;
      game.heal = false;
    } else if (game.poison && game.day > 1 && living().length <= 6) {
      const suspect = preferred(actor, living().filter((player) => player.index !== actor.index && player.index !== attack));
      if (suspect) {
        game.night.poison = suspect.index;
        game.poison = false;
      }
    }
  }
}

function progressNight() {
  const you = game.players[0];
  while (game.step < nightSteps.length) {
    const role = nightSteps[game.step];
    if (you.alive && you.role === role) {
      if (role !== "seer" || nightOptions(role).length) {
        if (role !== "witch" || game.heal || game.poison) {
          if (role === "witch") {
            record(game.night.attack === null ? "今夜没有袭击目标。" : "狼人的袭击目标是" + label(game.night.attack) + "。", {title:"女巫的视野", privateNote:true});
          }
          render();
          return;
        }
      }
    } else {
      botNight(role);
    }
    game.step++;
  }
  finishNight();
}

function applyNightAction() {
  if (game.phase !== "night") return;
  const role = nightSteps[game.step];
  const who = game.selected;
  if (!nightOptions(role).some((candidate) => candidate.index === who)) return;
  const you = game.players[0];
  if (role === "wolf") {
    game.night.attack = who;
    record("狼队选择袭击" + label(who) + "。", {title:"狼队", privateNote:true});
  } else if (role === "seer") {
    const team = side(game.players[who].role);
    you.known.set(who, team);
    record(label(who) + "属于" + faction(team) + "。", {title:"查验结果", privateNote:true});
    tab = "private";
  } else if (role === "guard") {
    game.lastGuard = who;
    game.night.defend = who;
    record("你守护了" + label(who) + "。", {title:"守夜记录", privateNote:true});
  } else {
    game.night.poison = who;
    game.poison = false;
    record("你对" + label(who) + "使用了毒药。", {title:"用药记录", privateNote:true});
  }
  advanceNight();
}

function advanceNight() {
  game.step++;
  game.mode = null;
  game.selected = null;
  progressNight();
}

function checkWin() {
  const all = living();
  const wolves = all.filter((player) => player.role === "wolf").length;
  if (wolves > 0 && wolves < all.length - wolves) return false;
  game.winner = wolves ? "wolf" : "village";
  game.phase = "end";
  game.selected = null;
  tab = "public";
  record(faction(game.winner) + "获胜。所有身份已公开。", {title:"对局结果", result:true});
  return true;
}

function finishNight() {
  const {attack, defend, healed, poison} = game.night;
  const dead = new Set();
  if (attack !== null && attack !== defend && !healed) dead.add(attack);
  if (poison !== null) dead.add(poison);
  game.phase = "talk";
  game.mode = null;
  game.selected = null;
  game.talked = false;
  for (const index of dead) game.players[index].alive = false;
  record(dead.size ? [...dead].map(label).join("、") + "昨夜出局。" : "昨夜平安，无人出局。", {title:"黎明公告", result:true});
  checkWin();
  render();
}

function statements() {
  if (game.talked) return;
  game.talked = true;
  for (const voter of living().filter((player) => player.index !== 0)) {
    const target = preferred(voter, living().filter((player) => player !== voter));
    const known = voter.known.get(target.index);
    let text;
    if (voter.role === "seer" && known === "wolf") {
      game.claimedSeer = voter.index;
      text = "我昨夜查到" + label(target.index) + "属于狼人阵营，我建议今天投这个位置。";
      game.suspicion[target.index] += .65;
    } else if (voter.role === "wolf" && game.claimedSeer !== undefined && game.claimedSeer !== target.index && voter.bias[target.index] > 1.3) {
      text = "查验可以造假。我更怀疑" + label(target.index) + "，看看对方怎么投。";
      game.suspicion[target.index] += .3;
    } else {
      const previous = game.rounds.at(-1)?.votes.find((vote) => vote.voter === target.index);
      if (previous) {
        text = label(target.index) + "上一轮投了" + label(previous.target) + "，我想再听听这个位置。";
      } else {
        text = [
          "我想先观察" + label(target.index) + "，首轮票很重要。",
          "我暂时没把握，" + label(target.index) + "是我今天重点关注的位置。",
          "我倾向投" + label(target.index) + "，大家留意票有没有突然集中。"
        ][(voter.index + game.day) % 3];
      }
      game.suspicion[target.index] += .25;
    }
    record(text, {title:label(voter.index)});
  }
  render();
}

function beginVote(message) {
  if (game.phase !== "talk" || !game.talked) return;
  if (message) {
    const index = game.selected;
    if (!game.players[0].alive || index === null || index === 0 || !game.players[index]?.alive) return;
    game.suspicion[index] += game.mode === "accuse" ? 1.6 : -1.35;
    record(game.mode === "accuse" ? "我怀疑" + label(index) + "。" : "我暂时相信" + label(index) + "。", {title:"你的发言"});
  }
  game.phase = "vote";
  game.ballot = null;
  game.mode = null;
  game.selected = null;
  record("全体存活玩家开始投票。", {title:"主持人"});
  render();
}

function voteOptions() {
  return living().filter((player) => player.index !== 0 && (!game.ballot || game.ballot.includes(player.index)));
}

function resolveVote() {
  if (game.phase !== "vote") return;
  const you = game.players[0];
  const options = voteOptions();
  if (you.alive && options.length && !options.some((candidate) => candidate.index === game.selected)) return;
  const candidates = game.ballot || living().map((player) => player.index);
  const votes = living().flatMap((voter) => {
    const eligible = candidates.filter((index) => index !== voter.index).map((index) => game.players[index]);
    const candidate = voter.index === 0 ? game.players[game.selected] : preferred(voter, eligible);
    return candidate ? [{voter:voter.index, target:candidate.index}] : [];
  });
  game.rounds.push({day:game.day, votes});
  const tallies = candidates.map((index) => ({index, count:votes.filter((vote) => vote.target === index).length}));
  const highest = Math.max(...tallies.map(({count}) => count));
  const tied = tallies.filter(({count}) => count === highest).map(({index}) => index);
  const summary = tallies.filter(({count}) => count > 0).sort((a,b) => b.count - a.count)
    .map(({index, count}) => label(index) + " " + count + " 票");
  record(summary.join("、") + "。", {title:game.ballot ? "加投结果" : "投票结果", result:true});
  record(votes.map(({voter, target}) => (voter+1) + " 号投 " + (target+1) + " 号").join("，") + "。", {title:"详细票型"});
  game.selected = null;
  if (tied.length > 1 && !game.ballot) {
    game.ballot = tied;
    record(tied.map(label).join("、") + "同票，进入加投。", {title:"主持人"});
    render();
    return;
  }
  if (tied.length === 1) {
    game.players[tied[0]].alive = false;
    record(label(tied[0]) + "被放逐出村。", {title:"放逐公告", result:true});
  } else {
    record("加投仍然平票，今天无人被放逐。", {title:"放逐公告", result:true});
  }
  game.phase = "dusk";
  checkWin();
  render();
}

function selectable() {
  if (!game.players[0].alive) return [];
  if (game.phase === "night") return nightOptions(nightSteps[game.step]);
  if (game.phase === "talk" && game.mode) return living().filter((player) => player.index !== 0);
  if (game.phase === "vote") return voteOptions();
  return [];
}

function button(text, action, primary = false, disabled = false) {
  return '<button class="' + (primary ? "primary" : "secondary") + '" data-action="' + action + '"' +
    (disabled ? " disabled" : "") + '>' + text + '</button>';
}

function renderHero() {
  let title;
  let text;
  let status;
  let buttons;
  const you = game.players[0];
  const picked = game.selected !== null;
  switch (game.phase) {
    case "ready":
      status = "等待开局"; title = "月下之宴"; text = "雾起时，九人走进同一间议事厅。谁会在天亮前消失？";
      buttons = button("开始游戏", "start", true);
      break;
    case "night": {
      status = "第 " + game.day + " 夜"; title = roles[you.role].name + "行动";
      const hints = {wolf:"狼队友由标记显示。选择一名其他阵营玩家作为目标。",seer:"选择一名尚未查验的玩家，对方的阵营会记入「我的线索」。",
        guard:"选择一名玩家，保护其免受今晚的狼人袭击。",witch:"选择一名玩家使用毒药，或返回用药选项。"};
      text = hints[you.role];
      if (you.role === "witch" && game.mode !== "poison") {
        text = game.night.attack === null ? "今夜没有袭击目标。你可以投毒或保留药剂。" : "今夜，狼人选择袭击" + label(game.night.attack) + "。";
        buttons = button("不用药", "skip-witch") + button("使用毒药", "poison", false, !game.poison) +
          button("使用解药", "heal", true, !game.heal || game.night.attack === null);
      } else {
        if (picked) text = "已选中" + label(game.selected) + "。";
        buttons = (you.role === "witch" ? button("返回用药选项", "cancel-poison") : "") +
          button("确认行动", "night-action", true, !picked);
      }
      break;
    }
    case "talk":
      status = "第 " + game.day + " 天 · 发言"; title = "白昼议事";
      text = game.mode ? (picked ? "已选中" + label(game.selected) + "。" : "点击议席，选择你要谈论的玩家。") :
        game.talked ? (you.alive ? "发言已记入村庄纪事。你可以表达怀疑、支持或直接投票。" : "你已出局，可以继续旁观。") : "天亮了。先听听在场玩家怎么说。";
      buttons = !game.talked ? button("听取发言", "statements", true) : game.mode ?
        button("取消", "cancel-talk") + button("确认发言", "speak", true, !picked) :
        (you.alive ? button("提出怀疑", "accuse") + button("表达支持", "support") : "") + button("进入投票", "begin-vote", true);
      break;
    case "vote":
      status = "第 " + game.day + " 天 · " + (game.ballot ? "加投" : "投票"); title = "放逐表决";
      text = picked ? "你准备投给" + label(game.selected) + "。" : !you.alive ? "你正在旁观，其他存活玩家将投票。" :
        voteOptions().length ? (game.ballot ? "请选择同票席位中的一人。" : "从议席选择一名玩家进行放逐。") : "你没有可投对象，本轮可以弃权。";
      buttons = button(you.alive && voteOptions().length ? "确认投票" : "查看票型", "resolve-vote", true, you.alive && voteOptions().length > 0 && !picked);
      break;
    case "dusk":
      status = "第 " + game.day + " 天 · 表决结束"; title = "暮色将至"; text = "当日表决已结束，详细票型已记入村庄纪事。";
      buttons = button("进入下一夜", "next-night", true);
      break;
    case "end":
      status = "对局结束"; title = faction(game.winner) + "获胜";
      text = (side(you.role) === game.winner ? "你的阵营赢得了这场推理。" : "你的阵营落败。") + "议席已公开所有身份。";
      buttons = button("再开一局", "again", true);
      break;
  }
  $("hero-status").textContent = status;
  $("hero-title").textContent = title;
  $("hero-text").textContent = text;
  $("controls").innerHTML = buttons;
}

function renderSeats() {
  const you = game.players[0];
  const available = selectable().map(({index}) => index);
  $("alive").textContent = "存活 " + living().length + " / " + roster.length;
  $("seats").innerHTML = game.players.map((player, index) => {
    const canPick = available.includes(index);
    const out = !player.alive;
    const known = game.phase === "end" ? roles[player.role].name :
      you.role === "wolf" && player.role === "wolf" && index !== 0 ? "狼队友" :
      index === 0 ? "我的席位" : you.known?.has(index) ? faction(you.known.get(index)) : "身份未知";
    const status = out && game.phase !== "end" ? "已出局" : known;
    const inner = '<span class="seat-top"><span class="seat-number">' + (index + 1) + ' 号</span>' +
      (out ? '<span aria-hidden="true">×</span>' : '') + '</span><span><strong>' + player.name + '</strong><small class="' +
      (known.includes("狼") ? "wolf-label" : "") + '">' + status + '</small></span>';
    const cls = 'class="seat' + (index === 0 ? ' me' : '') + (out ? ' out' : '') + (canPick ? ' target' : '') +
      (game.selected === index ? ' picked' : '') + '" style="--portrait:url(assets/seat-' + index + '.webp)"';
    return canPick ? '<button ' + cls + ' data-seat="' + index + '" aria-label="选择' + label(index) + '" aria-pressed="' +
      (game.selected === index) + '">' + inner + '</button>' : '<article ' + cls + ' aria-label="' + label(index) + '，' + status + '">' + inner + '</article>';
  }).join("");
}

function renderLog() {
  $("round").textContent = game.phase === "ready" ? "序幕" : "第 " + game.day + " 轮";
  $("public-tab").setAttribute("aria-pressed", tab === "public");
  $("private-tab").setAttribute("aria-pressed", tab === "private");
  const entries = tab === "public" ? game.events : game.notes;
  $("log").innerHTML = [...entries].reverse().map(({message, stage, title, result}) =>
    '<div class="event' + (result ? ' result' : '') + '"><small>' + stage + '</small><strong>' + title +
    '</strong><p>' + message + '</p></div>').join("") || '<p class="empty-log">你的身份和专属线索会显示在这里。</p>';
  $("log").scrollTop = 0;
}

function render() {
  const you = game.players[0];
  const ready = game.phase === "ready";
  const type = ready ? $("role-choice").value : you.role;
  const role = roles[type];
  $("private-label").textContent = ready ? "身份可选" : you.alive ? "仅自己可见" : "已出局 · 旁观";
  $("role-art").className = "role-art " + type;
  $("role-art").innerHTML = icon(role.path, 44);
  $("role-name").textContent = role.name;
  $("role-team").textContent = type === "random" ? "" : faction(side(type));
  $("role-description").textContent = role.detail;
  $("role-choose").hidden = !ready;
  $("role-extra").textContent = !ready && type === "witch" ?
    "解药 " + Number(game.heal) + " 瓶 · 毒药 " + Number(game.poison) + " 瓶" : "";
  for (const step of $("stages").children) {
    const current = step.dataset.stage === (game.phase === "dusk" ? "vote" : game.phase);
    step.classList.toggle("active", current);
    if (current) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  }
  renderHero();
  renderSeats();
  renderLog();
}

function modal(html) {
  $("dialog-content").innerHTML = html;
  $("dialog").showModal();
}

$("brand-icon").innerHTML = icon('<path d="M18 16a7 7 0 1 1-8-10 7 7 0 0 0 8 10Z"/><path d="M17 4v4m-2-2h4m2 5h.01"/>', 24);
$("rules").addEventListener("click", () => modal('<h2 id="dialog-title">游戏规则</h2><p>你与八名电脑玩家同桌。每轮先进行夜间行动，随后听取发言、选择是否表态，再投票放逐。</p>' +
  '<ul><li><b>夜间</b>：狼人共同选择袭击对象。预言家查验阵营，守卫抵挡狼人袭击。女巫可用解药救下被袭者或用毒药让一人出局。</li>' +
  '<li><b>发言</b>：听取其他人的说法，也可以支持或怀疑某个席位。发言会影响对方的判断。</li>' +
  '<li><b>投票</b>：得票最高者出局，不能投自己。同票者进入加投，再次同票则无人出局。</li>' +
  '<li><b>胜利</b>：狼人全部出局时好人胜。存活狼人不少于其他阵营总人数时狼人胜。出局后仍可旁观，阵营获胜即算获胜。</li></ul>' +
  '<form method="dialog" class="dialog-actions"><button class="primary" autofocus>返回游戏</button></form>'));
$("restart").addEventListener("click", () => {
  if (game.phase === "end" || game.phase === "ready") return reset();
  modal('<h2 id="dialog-title">开始新对局</h2><p>当前对局将结束，你可以重新选择身份。</p><form method="dialog" class="dialog-actions">' +
    '<button class="secondary" autofocus>取消</button><button class="primary" value="restart">确认新对局</button></form>');
});
$("dialog").addEventListener("close", () => {
  if ($("dialog").returnValue === "restart") reset();
  $("dialog").returnValue = "";
});
$("role-choice").addEventListener("change", render);
$("public-tab").addEventListener("click", () => { tab = "public"; renderLog(); });
$("private-tab").addEventListener("click", () => { tab = "private"; renderLog(); });
$("seats").addEventListener("click", (event) => {
  const el = event.target.closest("button[data-seat]");
  if (!el) return;
  const index = Number(el.dataset.seat);
  if (selectable().some((player) => player.index === index)) {
    game.selected = game.selected === index ? null : index;
    render();
    $("seats").querySelector('[data-seat="' + index + '"]')?.focus({preventScroll:true});
  }
});
$("controls").addEventListener("click", (event) => {
  const action = event.target.closest("button")?.dataset.action;
  switch (action) {
    case "start": start(); break;
    case "again": reset(); break;
    case "night-action": applyNightAction(); break;
    case "skip-witch": advanceNight(); break;
    case "poison": game.mode = "poison"; render(); break;
    case "cancel-poison": game.mode = null; game.selected = null; render(); break;
    case "heal":
      if (game.heal && game.night.attack !== null) {
        game.night.healed = true;
        game.heal = false;
        record("你使用解药救下了" + label(game.night.attack) + "。", {title:"用药记录", privateNote:true});
        advanceNight();
      }
      break;
    case "statements": statements(); break;
    case "accuse":
    case "support": game.mode = action; render(); break;
    case "cancel-talk": game.mode = null; game.selected = null; render(); break;
    case "speak": beginVote(true); break;
    case "begin-vote": beginVote(false); break;
    case "resolve-vote": resolveVote(); break;
    case "next-night": game.day++; beginNight(); break;
  }
});
reset();
