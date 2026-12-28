import { bestShieldGap } from '../core/systems/ShieldFormation';
import { sdk } from 'virtual:rgc-sdk';
import {
  ARMORY_EXPAND_STEP, ARMORY_NEW_MAX_SLOTS, ARMORY_MIN_SLOTS, CORE_ROLL_COST, getCoreSellValue, EXPAND_AD_LIMIT,
  type StartSector,
} from '../core/data/armory';
import { getSerpentWeaponName, SERPENTS } from '../core/data/serpents';
import { getWeaponSpec } from '../core/data/weapons';
import type { GameEngine } from '../core/GameEngine';
import { getThemeProfile } from '../core/data/themes';
import { consumeVanguard, grantVanguard, hasVanguardReady, type GameSaveV2 } from '../core/save';
import type { MergeStep } from '../core/systems/MergeResolver';
import type { CoreColor, CoreTier, ThemeId } from '../core/types';
import type { ArmoryRitualEffect } from '../render/ArmoryHangarRenderer';
import type { CanvasUiRenderer, UiActionId, UiModal } from '../render/CanvasUiRenderer';

export interface ArmorySoundHooks {
  playCoreSnap(): void;
  playCoreMix(): void;
  playCoreMerge(tier?: 1 | 2 | 3, chainDepth?: number): void;
  playRollCore(isRare?: boolean): void;
  playCoinRefund(): void;
  playUpgrade(): void;
}

function formatSynthesisToast(skin: ThemeId, steps: readonly MergeStep[]): string {
  const last = steps[steps.length - 1];
  const spec = getWeaponSpec(last.color, last.tier);
  const name = getSerpentWeaponName(skin, last.color);
  if (steps.length > 1) {
    return `✓ 连环合成 ×${steps.length}！进阶为 ${name} ★${last.tier}`;
  }
  if (last.count === 3) {
    return `✓ 升星成功！合成 ${name} ★${last.tier}`;
  }
  return `✓ 融合成功！${spec.recipeText} → ${name} ★${last.tier}`;
}

// The synchronous run:started listener writes the new checkpoint and the spent
// grant together. Never persist a cleared checkpoint between confirmation and launch.
export function startNewRun(engine: GameEngine, save: GameSaveV2): void {
  const seed = (Date.now() >>> 0) || 1337;
  const vanguardAdBoost = consumeVanguard(save, seed);
  engine.startRun(seed, { vanguardAdBoost });
}

// Both shells route normal starts and map trials through the same confirmation sequence.
export function createRunLauncher(
  engine: GameEngine,
  getSave: () => GameSaveV2,
  armoryAction: ReturnType<typeof createArmoryActions>,
  setModal: (modal: UiModal) => void,
) {
  let trial: ThemeId | undefined;
  let overwriteSeed: number | undefined;
  return (action: UiActionId, modal: UiModal): false | void | Promise<void> => {
    if (engine.phase !== 'title') return false;
    if (action === 'start' || action.startsWith('trial_theme:')) {
      trial = action === 'start' ? undefined : action.slice(12) as ThemeId;
      overwriteSeed = undefined;
    } else if (action === 'confirm_new_run_overwrite' && modal === 'confirm_overwrite_run') {
      overwriteSeed = getSave().activeRun?.runSeed;
    } else if ((action !== 'start_confirmed' && action !== 'reset_easy_start') || modal !== 'confirm_high_diff') {
      return false;
    }

    const checkpoint = getSave().activeRun;
    if (checkpoint && checkpoint.runSeed !== overwriteSeed) return setModal('confirm_overwrite_run');
    const confirmed = action === 'start_confirmed' || action === 'reset_easy_start';
    if (!confirmed && engine.armory.selectedStartDistrict >= 7) return setModal('confirm_high_diff');
    return armoryAction(confirmed ? action : 'start', trial);
  };
}

export function createArmoryActions(
  engine: GameEngine,
  ui: Pick<CanvasUiRenderer, 'armorySlot' | 'conflicts'> & Partial<Pick<CanvasUiRenderer, 'sale' | 'titlePrepMode' | 'cancelArmoryDrag' | 'armoryPage' | 'armoryPresetsOpen' | 'armoryPreviewSkin' | 'adsAvailable' | 'scrollArmoryBy' | 'triggerArmoryPulse' | 'triggerArmoryRitual'>>,
  getSave: () => GameSaveV2,
  persist: () => void,
  toast: (text: string) => void,
  close: () => void,
  sound?: ArmorySoundHooks,
  deploy: (launch: () => void) => void = launch => launch(),
  setModal: (modal: UiModal) => void = () => {},
) {
  let pending = false;
  let choice: UiModal = 'none';
  const prompt = (modal: UiModal) => {
    choice = modal;
    setModal(modal);
  };

  const fireSynthesisFeedback = (
    focusIdx: number,
    steps: readonly MergeStep[],
    fallbackColor: CoreColor,
    fallbackTier: CoreTier,
  ): void => {
    if (steps.length > 1) {
      const last = steps[steps.length - 1];
      ui.triggerArmoryRitual?.('chain', focusIdx, last.color, last.tier);
      sound?.playCoreMerge(last.tier, steps.length);
    } else if (steps.length === 1 && steps[0].count === 3) {
      ui.triggerArmoryRitual?.('upgrade', focusIdx, steps[0].color, steps[0].tier);
      sound?.playCoreMerge(steps[0].tier, 1);
    } else if (steps.length === 1) {
      ui.triggerArmoryRitual?.('mix', focusIdx, steps[0].color, steps[0].tier);
      sound?.playCoreMix();
    } else {
      ui.triggerArmoryRitual?.('insert', focusIdx, fallbackColor, fallbackTier);
      sound?.playCoreSnap();
    }
  };

  const handle = async (action: UiActionId, trial?: ThemeId) => {
    if (pending) return;
    if (!action.startsWith('armory:sell:')) ui.sale = null;
    if (action === 'quick_dock') {
      if (!engine.quickDockActive && !engine.startQuickDockAll()) toast('暂无可装配位置');
      return;
    }
    if (action === 'cycle_dock') {
      const next = { expand: 'merge', merge: 'free_mix', free_mix: 'expand' } as const;
      engine.quickDockPolicy = next[engine.quickDockPolicy];
      persist();
      return;
    }
    if (engine.phase !== 'title') return;
    const save = getSave();
    const armory = engine.armory;
    const a = armory.state;
    const fullHint = () => a.unlockedSlots >= ARMORY_NEW_MAX_SLOTS
      ? `已达 ${a.unlockedSlots} 节上限，请拖入合成位或卖出旧节腾位`
      : `已达 ${a.unlockedSlots} 节上限，可拖入合成位、扩编或卖出旧节`;
    const displaySkin = ui.armoryPreviewSkin ?? engine.activeSerpent;
    ui.conflicts = [];
    let [, kind, value, extra] = action.split(':');

    if (action === 'open_armory' || action === 'exit_new_run_prep' || action === 'armory:exit_preview' || action === 'close_modal') {
      ui.armoryPreviewSkin = null;
      ui.cancelArmoryDrag?.();
      engine.previewTitle();
      if (action === 'exit_new_run_prep') ui.titlePrepMode = false;
      return prompt(action === 'open_armory' || choice === 'confirm_expand' ? 'armory' : 'none');
    }
    if (action.startsWith('theme_step:') || kind === 'serpent_step' || kind === 'serpent') {
      const map = action.startsWith('theme_step:');
      const order: ThemeId[] = ['industrial', 'cyber', 'alien'];
      const current = map ? engine.displayTheme : engine.displaySerpent;
      const target = kind === 'serpent' ? value as ThemeId
        : order[(order.indexOf(current) + (Number(map ? kind : value) > 0 ? 1 : 2)) % 3];
      if (save.activeRun) ui.titlePrepMode = true;
      if (map ? engine.setActiveTheme(target) : engine.setActiveSerpent(target)) persist();
      else engine.previewTitle(map ? 'theme' : 'skin', target);
      return;
    }
    if (ui.armoryPreviewSkin && !engine.isSerpentUnlocked(ui.armoryPreviewSkin)
      && !['skin', 'coin_unlock_skin', 'ad_unlock_skin', 'scroll'].includes(kind)) return;

    if (action === 'start' || action === 'start_confirmed' || action === 'reset_easy_start') {
      const approvedSeed = save.activeRun?.runSeed;
      if (trial && ui.adsAvailable) {
        pending = true;
        try {
          if (!(await sdk.ads.showRewarded('trial_' + trial)).rewarded) return toast('完整观看广告后可试玩');
        } catch {
          return toast('广告暂不可用，请稍后再试');
        } finally {
          pending = false;
        }
      }
      deploy(() => {
        if (getSave().activeRun?.runSeed !== approvedSeed) return toast('云端断点已更新，请重新确认开局');
        if (engine.phase !== 'title' || (trial && !engine.startThemeTrial(trial))) return;
        if (action === 'reset_easy_start') armory.selectSector(1);
        close();
        startNewRun(engine, getSave());
      });
      return;
    }

    if (action.startsWith('ad_unlock_theme:') || action.startsWith('coin_unlock_theme:')) {
      const id = kind as ThemeId;
      if (engine.unlockedThemes.includes(id)) return;
      const profile = getThemeProfile(id);
      if (action.startsWith('coin_')) {
        if (!engine.unlockThemeWithCoins(id, save.coins)) return toast('金币不足，还差 ' + (profile.unlockCoins - save.coins) + ' 金币');
        save.coins -= profile.unlockCoins;
      } else {
        if (!ui.adsAvailable) return;
        pending = true;
        try {
          if (!(await sdk.ads.showRewarded('unlock_' + id)).rewarded) return toast('完整观看广告后可累计战场解锁进度');
          engine.recordThemeAd(id);
        } catch {
          return toast('广告暂不可用，请稍后再试');
        } finally {
          pending = false;
        }
      }
      const unlocked = engine.setActiveTheme(id);
      persist();
      if (unlocked) {
        sound?.playUpgrade();
        return toast(`✓ 已永久解锁并装备 ${profile.name}！`);
      }
      return toast(`✓ 战场解锁进度 ${engine.themeAdProgress[id]}/${profile.unlockAdsRequired}`);
    }

    // ==================== 1. SERPENT SKIN SWITCHING & AD UNLOCK ====================
    if (kind === 'skin') {
      ui.cancelArmoryDrag?.();
      const target = value as ThemeId;
      if (engine.isSerpentUnlocked(target)) {
        engine.setActiveSerpent(target);
        ui.armoryPreviewSkin = null;
        persist();
        return toast(`✓ 已切换巨蟒形态：${SERPENTS[target].name}`);
      }
      ui.armoryPreviewSkin = target;
      return;
    }

    if (kind === 'ad_unlock_skin' || kind === 'coin_unlock_skin') {
      const target = value as ThemeId;
      if (engine.isSerpentUnlocked(target)) {
        engine.setActiveSerpent(target);
        ui.armoryPreviewSkin = null;
        persist();
        return toast(`✓ 已装备 ${SERPENTS[target].name}`);
      }
      if (kind === 'coin_unlock_skin') {
        const price = SERPENTS[target].unlockCoins;
        if (!engine.unlockSerpentWithCoins(target, save.coins)) return toast(`金币不足，还差 ${price - save.coins} 金币`);
        save.coins -= price;
        engine.setActiveSerpent(target);
        ui.armoryPreviewSkin = null;
        persist();
        sound?.playUpgrade();
        return toast(`✓ 已永久解锁并装备 ${SERPENTS[target].name}！`);
      }
      if (ui.adsAvailable === false) return;
      pending = true;
      try {
        const result = await sdk.ads.showRewarded(`unlock_skin_${target}`);
        if (!result.rewarded) return toast('完整观看广告后即可累计皮肤解锁进度');
        if (engine.phase !== 'title') return;
        const res = engine.recordSerpentAd(target);
        if (res.unlocked) {
          ui.armoryPreviewSkin = null;
          sound?.playUpgrade();
          persist();
          return toast(`✓ 永久解锁并装备 ${SERPENTS[target].name}！`);
        }
        sound?.playUpgrade();
        persist();
        return toast(`✓ 解锁进度 ${res.progress}/${res.required}（再看 ${res.required - res.progress} 次即可永久解锁 ${SERPENTS[target].name}）`);
      } catch {
        return toast('广告暂不可用，请稍后再试');
      } finally {
        pending = false;
      }
    }

    if (kind === 'sector_step') {
      const sectors: StartSector[] = [1, 4, 7, 10];
      const unlocked = sectors.filter(d => d <= engine.armory.bestDistrict);
      if (unlocked.length <= 1) return toast('通关第3区后解锁更高出击战区');
      const delta = Number(value) >= 0 ? 1 : -1;
      const cur = Math.max(0, unlocked.indexOf(armory.selectedStartDistrict));
      const next = unlocked[(cur + delta + unlocked.length) % unlocked.length];
      armory.selectSector(next);
      persist();
      return;
    }

    if (kind === 'scroll') {
      ui.scrollArmoryBy?.((Number(value) >= 0 ? 1 : -1) * 260);
      return;
    }

    if (kind === 'slot') {
      const index = Number(value);
      if (index >= 0 && index < a.slots.length) ui.armorySlot = index;
      return;
    }

    // ==================== 2. BLIND-BOX CORE DRAW (ROLL / RE-ROLL) ====================
    if (kind === 'roll' || kind === 'ad_roll') {
      const ad = kind === 'ad_roll';
      if (ad) {
        if (ui.adsAvailable === false) return;
        const { remaining, cooldown } = armory.adRollStatus();
        if (!remaining) return toast('今日免费广告抽核已用完');
        if (cooldown) return toast(`还需等待 ${cooldown} 秒`);
        pending = true;
        try {
          if (!(await sdk.ads.showRewarded('armory_ad_roll')).rewarded) return toast('完整观看广告后可免费抽核');
        } catch {
          return toast('广告暂不可用，请稍后再试');
        } finally {
          pending = false;
        }
        if (engine.phase !== 'title') return;
      }
      const wallet = getSave();
      const res = ad ? armory.claimAdRoll(wallet.coins) : armory.rollCore(wallet.coins);
      if (!res?.ok || !res.core) {
        if (ad) return toast('当前无法免费抽核');
        const refund = a.pendingCore ? getCoreSellValue(a.pendingCore.color, a.pendingCore.tier) : 0;
        return toast(`金币不足！抽取星核需要 ${CORE_ROLL_COST} 金币（还差 ${armory.rollCost - wallet.coins - refund}）`);
      }
      wallet.coins = res.coins;
      const isRare = res.core.tier >= 2 || res.core.color === 'orange' || res.core.color === 'green' || res.core.color === 'purple';
      sound?.playRollCore(isRare);
      ui.triggerArmoryRitual?.('roll', -1, res.core.color, res.core.tier);
      persist();
      const name = getSerpentWeaponName(displaySkin, res.core.color);
      const rareTag = res.core.color === 'shield' ? '独立盾核 · ' : res.core.tier >= 2 ? '✦ 稀有金核！' : isRare ? '✦ 进阶混色！' : '';
      const refundNote = (res.replacedPendingRefund ?? 0) > 0 ? `已回收旧待装核 +${res.replacedPendingRefund} 金币 · ` : '';
      return toast(`✓ ${refundNote}${rareTag}抽中 ${name} ★${res.core.tier}，拖上蛇身缝隙即可装配`);
    }

    // Quick-tap on the pending core pedestal: auto-pick the best merge gap (or append to tail if open)!
    if (kind === 'pending') {
      const pendingCore = a.pendingCore;
      if (!pendingCore) return;
      const shieldGap = pendingCore.color === 'shield' ? bestShieldGap(a.slots, pendingCore.tier, a.unlockedSlots) : null;
      let bestGap = shieldGap ?? a.slots.length;
      let bestPriority = shieldGap === null ? -1 : 1;
      for (let g = 0; shieldGap === null && g <= a.slots.length; g += 1) {
        const prev = armory.previewGap(pendingCore, g);
        if (prev.overLimit || prev.noOffense) continue;
        const pri = prev.steps.length > 1 ? 4 : prev.steps[0]?.count === 3 ? 3 : prev.steps.length === 1 ? 2 : 1;
        if (pri > bestPriority) {
          bestPriority = pri;
          bestGap = g;
        }
      }
      if (bestPriority < 0) {
        return toast(fullHint());
      }
      kind = 'insert_pending';
      value = String(bestGap);
    }

    if (kind === 'insert_pending') {
      const gap = Number(value);
      const drawn = a.pendingCore;
      if (!drawn) return;
      const res = armory.insertPendingAt(gap);
      if (!res.ok) {
        if (res.overLimit) {
          return toast(fullHint());
        }
        return toast('至少需保留 1 枚进攻核心');
      }
      ui.armorySlot = res.focusIndex;
      fireSynthesisFeedback(res.focusIndex, res.steps, drawn.color, drawn.tier);
      persist();
      if (res.steps.length > 0) return toast(formatSynthesisToast(displaySkin, res.steps));
      return toast(`✓ 已装配第 ${res.focusIndex + 1} 节 · ${getSerpentWeaponName(displaySkin, drawn.color)} ★${drawn.tier}`);
    }

    // ==================== 3. 1:1 LIVE-COMBAT SEGMENT REORDER / SYNTHESIS ====================
    if (kind === 'move') {
      const from = Number(value);
      const targetGap = Number(extra);
      const src = a.slots[from];
      if (!src) return;
      const res = armory.moveSegmentToGap(from, targetGap);
      if (!res.ok) return toast('至少需保留 1 枚进攻核心');
      ui.armorySlot = res.focusIndex;
      if (res.steps.length > 0 || res.focusIndex !== from) {
        fireSynthesisFeedback(res.focusIndex, res.steps, src.color, src.tier);
        persist();
        if (res.steps.length > 0) return toast(formatSynthesisToast(displaySkin, res.steps));
        return toast(`✓ 已调整至第 ${res.focusIndex + 1} 节`);
      }
      return;
    }

    // Legacy swap action (preserved for backward-compatible callers)
    if (kind === 'swap') {
      const from = Number(value);
      const to = Number(extra);
      if (from === to || from < 0 || to < 0 || from >= a.slots.length || to >= a.slots.length) return;
      const swapped = a.slots.map(s => ({ ...s }));
      [swapped[from], swapped[to]] = [swapped[to], swapped[from]];
      const res = armory.commitWithSynthesis(swapped, to);
      if (!res.ok) {
        ui.conflicts = [from, to];
        return toast('至少需保留 1 枚进攻核心');
      }
      ui.armorySlot = res.focusIndex;
      fireSynthesisFeedback(res.focusIndex, res.steps, swapped[to].color, swapped[to].tier);
      persist();
      if (res.steps.length > 0) return toast(formatSynthesisToast(displaySkin, res.steps));
      return toast(`✓ 已调换 第${from + 1}节 ⇄ 第${to + 1}节`);
    }

    // ==================== 4. SELL / RECYCLE SEGMENT FOR COIN REFUND ====================
    if (kind === 'sell') {
      const idx = Number(value);
      const slot = a.slots[idx];
      if (!slot) return;
      const now = Date.now();
      if (a.slots.length > ARMORY_MIN_SLOTS && (ui.sale?.slot !== slot || ui.armorySlot !== idx || now >= ui.sale.until)) {
        ui.armorySlot = idx;
        ui.sale = { slot, until: now + 3000 };
        return;
      }
      ui.sale = null;
      const res = armory.sellSegment(idx);
      if (!res.ok) {
        if (res.reason === 'min_length') return toast(`最少需保留 ${ARMORY_MIN_SLOTS} 节蛇身，无法继续卖出`);
        if (res.reason === 'last_offense') return toast('至少需保留 1 枚进攻核心，无法卖出最后一枚');
        return toast('无法卖出该节段');
      }
      save.coins += res.refund;
      ui.armorySlot = res.focusIndex;
      sound?.playCoinRefund();
      ui.triggerArmoryRitual?.('sell', res.focusIndex, res.sold!.color, res.sold!.tier, { refund: res.refund });
      persist();
      const soldName = getSerpentWeaponName(displaySkin, res.sold!.color);
      if (res.steps.length > 0) {
        return toast(`✓ 卖出 ${soldName} 返还 +${res.refund} 金币，并触发连锁合成！`);
      }
      return toast(`✓ 已回收 ${soldName} ★${res.sold!.tier}，返还 +${res.refund} 金币`);
    }

    // ==================== 5. +5 SLOT PACK EXPANSION ====================
    if (kind === 'expand' || kind === 'coin_expand' || kind === 'ad_expand') {
      if (a.unlockedSlots >= ARMORY_NEW_MAX_SLOTS) return toast(`已达最大编队上限（${a.unlockedSlots} 节）`);
      if (kind === 'expand') return prompt('confirm_expand');
      if (choice !== 'confirm_expand') return;
      if (kind === 'coin_expand') {
        const res = armory.purchaseExpandPack(save.coins);
        if (!res.ok) return toast(`扩编 +${ARMORY_EXPAND_STEP} 节还差 ${armory.nextExpandPackCost - save.coins} 金币`);
        save.coins = res.coins;
      } else {
        if (ui.adsAvailable === false) return;
        pending = true;
        try {
          if (!(await sdk.ads.showRewarded('armory_expand')).rewarded) return toast('完整观看广告后可累计扩编进度');
          if (engine.phase !== 'title') return;
          const progress = armory.recordExpandAd();
          if (progress < EXPAND_AD_LIMIT) {
            persist();
            return toast(`✓ 免费扩编进度 ${progress}/${EXPAND_AD_LIMIT}`);
          }
        } catch {
          return toast('广告暂不可用，请稍后再试');
        } finally {
          pending = false;
        }
      }
      persist();
      prompt('armory');
      sound?.playUpgrade();
      return toast(`✓ 编队上限已扩编至 ${armory.state.unlockedSlots} 节！`);
    }

    if (kind === 'vanguard' || kind === 'confirm_vanguard') {
      if (hasVanguardReady(save)) return toast('✓ 先锋增援已就绪，下一局开战自动生效');
      if (ui.adsAvailable === false) return;
      if (kind === 'confirm_vanguard') {
        if (choice !== 'confirm_vanguard_new_run') return;
        prompt('none');
      } else if (save.activeRun) return prompt('confirm_vanguard_new_run');
      pending = true;
      try {
        if (!(await sdk.ads.showRewarded('armory_vanguard')).rewarded) return toast('完整观看后可领取奖励');
        const latest = getSave();
        if (!hasVanguardReady(latest)) {
          const id = `vg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          if (!grantVanguard(latest, id)) return toast('先锋凭证未保存，请检查设备时间');
          persist();
          sound?.playUpgrade();
        }
        return toast('✓ 先锋增援已就绪，下一局开战自动生效');
      } catch {
        return toast('广告暂不可用，请稍后再试');
      } finally {
        pending = false;
      }
    }

    // Legacy unexposed reset/template actions are intentionally disabled to prevent sell-and-reset infinite-gold loops.
    if (kind === 'sector') {
      if (!armory.selectSector(Number(value) as StartSector)) return toast('先到达对应战区');
      persist();
    }
  };
  return Object.assign(handle, { isPending: () => pending });
}
