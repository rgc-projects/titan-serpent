import { sdk } from 'virtual:rgc-sdk';
import type { GameEngine } from '../core/GameEngine';
import type { GameSaveV2 } from '../core/save';
import type { CanvasUiRenderer, UiActionId, UiModal } from '../render/CanvasUiRenderer';

export function createBattleActions(
  engine: GameEngine, ui: Pick<CanvasUiRenderer, 'adsAvailable'>, getSave: () => GameSaveV2,
  persist: () => void, checkpoint: (force: boolean) => void, setModal: (modal: UiModal) => void,
  toast: (text: string) => void, upgradeSound: () => void,
) {
  let pending = false;
  async function reward(placement: 'tactical_airdrop' | 'revive' | 'double_coins') {
    if (!ui.adsAvailable) return;
    const seed = engine.runSeed;
    pending = true;
    try {
      const result = await sdk.ads.showRewarded(placement);
      if (!result.rewarded) return toast('完整观看广告后可领取奖励');
    } catch {
      return toast('广告暂不可用，请稍后再试');
    } finally {
      pending = false;
    }
    if (engine.runSeed !== seed) return;
    if (placement === 'tactical_airdrop') {
      if (!engine.claimTacticalAirdrop()) return;
      checkpoint(true);
      upgradeSound();
      toast('✓ 战术空投抵达 · ★2 稀有核心已投放');
    } else if (placement === 'revive') {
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
    switch (action) {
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
      case 'tactical_airdrop':
        if (modal === 'none' && engine.canTacticalAirdrop) return reward('tactical_airdrop');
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
