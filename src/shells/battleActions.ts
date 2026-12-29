import { sdk } from 'virtual:rgc-sdk';
import { canClaim, claimAllBountiesWithAd, claimBounty, dailyBounties, remainingBountyCoins } from '../core/data/bounties';
import { showUpgradeHint } from '../core/data/metaTech';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';
import type { CanvasUiRenderer, UiActionId, UiModal } from '../render/CanvasUiRenderer';
import { formatRewardedAdFailure } from './armoryActions';

export function createBattleActions(
  engine: GameEngine, ui: Pick<CanvasUiRenderer, 'adsAvailable'>, getSave: () => GameSaveV2,
  persist: () => void, checkpoint: (force: boolean) => void, setModal: (modal: UiModal) => void,
  toast: (text: string) => void, upgradeSound: () => void, pullCloud?: () => Promise<boolean>,
) {
  let pending = false;

  async function collectBase(i: number) {
    const b = dailyBounties(getSave());
    if (!canClaim(b, i)) return;
    pending = true;
    try {
      await pullCloud?.();
      const current = dailyBounties(getSave());
      if (current.date !== b.date || !canClaim(current, i)) return toast('悬赏状态已更新');
      const amount = claimBounty(getSave(), i, b.date, false);
      if (!amount) return toast('悬赏状态已更新');
      persist();
      upgradeSound();
      toast(`悬赏已到账 +${amount} 金币`);
    } catch {
      toast('领取失败，请稍后重试');
    } finally {
      pending = false;
    }
  }

  async function collectAllWithAd() {
    if (!ui.adsAvailable) return;
    const b = dailyBounties(getSave());
    if (remainingBountyCoins(b) <= 0) return toast('今日悬赏已全部领取');
    pending = true;
    try {
      await pullCloud?.();
      const current = dailyBounties(getSave());
      if (current.date !== b.date || remainingBountyCoins(current) <= 0) return toast('悬赏状态已更新');
      const adRes = await sdk.ads.showRewarded('daily_bounty');
      if (adRes.rewarded !== true) {
        const msg = formatRewardedAdFailure(adRes.reason, '完整观看广告后可一键领取全部悬赏');
        if (msg) toast(msg);
        return;
      }
      const amount = claimAllBountiesWithAd(getSave(), b.date);
      if (!amount) return toast('悬赏状态已更新');
      persist();
      upgradeSound();
      toast(`✓ 已一键领取全部悬赏 +${amount} 金币`);
    } catch {
      toast('领取失败，请稍后重试');
    } finally {
      pending = false;
    }
  }

  async function reward(placement: 'revive' | 'double_coins') {
    if (!ui.adsAvailable) return;
    const seed = engine.runSeed;
    pending = true;
    try {
      const result = await sdk.ads.showRewarded(placement);
      if (!result.rewarded) {
        const msg = formatRewardedAdFailure(result.reason, '完整观看广告后可领取奖励');
        if (msg) toast(msg);
        return;
      }
    } catch {
      return toast('广告暂不可用，请稍后再试');
    } finally {
      pending = false;
    }
    if (engine.runSeed !== seed) return;
    if (placement === 'revive') {
      if (engine.reviveWithAd()) checkpoint(true);
    } else {
      const bonus = engine.claimDoubleCoinsWithAd(getSave());
      if (bonus > 0) {
        persist();
        upgradeSound();
        toast(`双倍赏金已到账！额外 +${bonus} 金币`);
      }
    }
  }

  // Only unhandled actions fall through to the platform shell.
  return (action: UiActionId, modal: UiModal): false | void | Promise<void> => {
    if (pending) return;
    if (action === 'bounty:claim_all_ad') {
      if (modal === 'bounties' && engine.phase === 'title') return collectAllWithAd();
      return;
    }
    if (action.startsWith('bounty:base:')) {
      if (modal === 'bounties' && engine.phase === 'title') {
        return collectBase(Number(action.slice('bounty:base:'.length)));
      }
      return;
    }
    switch (action) {
      case 'open_bounties':
        if (engine.phase === 'title' && modal === 'none') setModal('bounties');
        return;
      case 'open_upgrades':
        if (engine.phase === 'title' && showUpgradeHint(getSave())) {
          getSave().upgradeHintSeen = true;
          persist();
        }
        setModal('upgrades');
        return;
      case 'cycle_zoom':
      case 'toggle_auto_zoom':
        if (action === 'cycle_zoom') engine.cycleCameraZoom();
        else engine.toggleAutoZoom();
        if (engine.phase !== 'playing') persist();
        else if (!engine.drag) checkpoint(true);
        return;
      case 'request_extract':
        if (engine.phase === 'paused' && engine.canExtract && modal === 'none') setModal('confirm_extract');
        return;
      case 'confirm_extract_now':
        if (modal === 'confirm_extract' && engine.phase === 'paused') {
          setModal('none');
          engine.extractRun();
        }
        return;
      case 'revive_ad':
        if (engine.phase === 'gameover' && engine.runEndReason === 'defeat' && !engine.reviveUsed) return reward('revive');
        return;
      case 'double_coins_ad':
        if (engine.phase === 'gameover' && !engine.doubleCoinsClaimed && engine.lastRunBattleCoins > 0) return reward('double_coins');
        return;
      default: return false;
    }
  };
}
