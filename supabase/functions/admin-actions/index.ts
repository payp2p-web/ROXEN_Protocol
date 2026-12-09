import { buildCorsHeaders, jsonResponse } from '../_shared/cors.ts';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  createServiceClient,
  requireAdmin,
  validateExternalRpcUrl,
  writeActivityLog,
} from '../_shared/supabaseAdmin.ts';

function generateCode(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function computeUnlockedNftLevel(directPartnersCount: number): number {
  const safe = Math.max(0, Math.floor(directPartnersCount));
  return Math.max(1, Math.floor(Math.sqrt(safe + 1)));
}

function calculateProportionalReward(
  userMiningTokens: number,
  totalMiningTokens: number,
  availableDistributionAmount: number,
): number {
  if (userMiningTokens <= 0 || totalMiningTokens <= 0 || availableDistributionAmount <= 0) {
    return 0;
  }
  const raw = (userMiningTokens / totalMiningTokens) * availableDistributionAmount;
  return Math.floor(raw * 1_000_000) / 1_000_000;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const supabaseAdmin = createServiceClient();
    const { user: adminUser, role } = await requireAdmin(supabaseAdmin, req);

    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || '').trim();
    const actorEmail = adminUser.email || adminUser.id;
    const now = new Date().toISOString();

    if (role === 'AUDITOR' && action !== '') {
      return jsonResponse(
        req,
        { error: 'AUDITOR role has read-only permissions and cannot perform mutations.' },
        403,
      );
    }

    switch (action) {
      case 'toggle_user_suspension': {
        const targetUid = String(body.targetUid || '').trim();
        const reason = String(body.reason || 'Administrative review').trim().slice(0, 300);
        if (!UUID_REGEX.test(targetUid)) {
          return jsonResponse(req, { error: 'Invalid target user UUID.' }, 400);
        }
        if (targetUid === adminUser.id) {
          return jsonResponse(req, { error: 'You cannot suspend your own account.' }, 400);
        }

        const { data: target, error: targetErr } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('id', targetUid)
          .single();

        if (targetErr || !target) {
          return jsonResponse(req, { error: 'Target user profile not found.' }, 404);
        }
        if (target.user_id === 1 && role !== 'SUPER_ADMIN') {
          return jsonResponse(req, { error: 'Only SUPER_ADMIN may modify User ID 1.' }, 403);
        }

        const nextStatus = target.account_status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
        const { error: updErr } = await supabaseAdmin
          .from('profiles')
          .update({ account_status: nextStatus, updated_at: now })
          .eq('id', targetUid);

        if (updErr) throw new Error(updErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: nextStatus === 'SUSPENDED' ? 'SUSPEND_USER' : 'REACTIVATE_USER',
          targetType: 'user',
          targetId: targetUid,
          summary: `User ID ${target.user_id} (${target.display_name}) set to ${nextStatus}. Reason: ${reason || 'Admin action'}`,
        });

        return jsonResponse(req, { status: nextStatus });
      }

      case 'save_platform_config': {
        const cfg = (body.config || {}) as Record<string, unknown>;
        const summary = String(
          body.summary || 'Updated platform branding, Telegram URL, blockchain network, and token contracts.',
        )
          .trim()
          .slice(0, 400);

        const rawRpc = String(cfg.rpcUrl || '').trim();
        if (rawRpc) {
          validateExternalRpcUrl(rawRpc);
        }

        const rawSymbol = String(cfg.xrockSymbol || '').trim();
        const safeSymbol =
          rawSymbol && rawSymbol.toUpperCase() !== 'XROCK' ? rawSymbol.slice(0, 20) : 'GRAM';

        const xrockDec =
          cfg.xrockDecimals === null || cfg.xrockDecimals === undefined || cfg.xrockDecimals === ''
            ? null
            : Math.max(0, Math.min(36, Math.floor(Number(cfg.xrockDecimals))));

        const miningDec =
          cfg.miningTokenDecimals === null ||
          cfg.miningTokenDecimals === undefined ||
          cfg.miningTokenDecimals === ''
            ? null
            : Math.max(0, Math.min(36, Math.floor(Number(cfg.miningTokenDecimals))));

        const wMinGram =
          cfg.withdrawalMinXrock === null ||
          cfg.withdrawalMinXrock === undefined ||
          cfg.withdrawalMinXrock === ''
            ? null
            : Math.max(0, Number(cfg.withdrawalMinXrock));

        const wMinMining =
          cfg.withdrawalMinMiningToken === null ||
          cfg.withdrawalMinMiningToken === undefined ||
          cfg.withdrawalMinMiningToken === ''
            ? null
            : Math.max(0, Number(cfg.withdrawalMinMiningToken));

        const { error: updErr } = await supabaseAdmin
          .from('app_settings')
          .update({
            platform_name: String(cfg.platformName || 'ROXEN').trim().slice(0, 40) || 'ROXEN',
            logo_url: String(cfg.logoUrl || '').trim().slice(0, 600),
            telegram_url: String(cfg.telegramUrl || '').trim().slice(0, 400),
            network_name: String(cfg.networkName || '').trim().slice(0, 80),
            chain_id: String(cfg.chainId || '').trim().slice(0, 32),
            rpc_url: rawRpc.slice(0, 400),
            explorer_url: String(cfg.explorerUrl || '').trim().slice(0, 400),
            wallet_connector: 'TON Connect 2.0',
            wallet_connect_project_id: String(cfg.walletConnectProjectId || '').trim().slice(0, 400),
            treasury_wallet_address: String(cfg.treasuryWalletAddress || '').trim().slice(0, 100),
            allow_shared_wallets: Boolean(cfg.allowSharedWallets),
            reward_token_symbol: safeSymbol,
            reward_token_contract_address: String(cfg.xrockContractAddress || '').trim().slice(0, 100),
            reward_token_decimals: xrockDec,
            duo_activation_price: 0.25,
            mining_token_name: String(cfg.miningTokenName || 'ROXEN Coin').trim().slice(0, 60) || 'ROXEN Coin',
            mining_token_symbol: String(cfg.miningTokenSymbol || 'ROXEN').trim().slice(0, 20) || 'ROXEN',
            mining_token_contract_address: String(cfg.miningTokenContractAddress || '').trim().slice(0, 100),
            mining_token_decimals: miningDec,
            mining_token_supply: String(cfg.miningTokenSupply || '').trim().slice(0, 60),
            mining_token_network: String(cfg.miningTokenNetwork || '').trim().slice(0, 80),
            withdrawal_min_gram: wMinGram,
            withdrawal_min_mining_token: wMinMining,
            updated_by_uuid: adminUser.id,
            updated_at: now,
          })
          .eq('id', 'global');

        if (updErr) throw new Error(updErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'UPDATE_PLATFORM_CONFIG',
          targetType: 'config',
          targetId: 'global',
          summary,
        });

        return jsonResponse(req, { ok: true });
      }

      case 'save_mining_rates': {
        const rawRates = (body.rates || {}) as Record<string, unknown>;
        const sanitized: Record<string, number> = {};
        for (const [lvl, val] of Object.entries(rawRates)) {
          const num = Number(val);
          if (/^[0-9]+$/.test(lvl) && Number.isFinite(num) && num >= 0) {
            sanitized[lvl] = num;
          }
        }

        const { error: updErr } = await supabaseAdmin
          .from('app_settings')
          .update({
            mining_rates: sanitized,
            updated_by_uuid: adminUser.id,
            updated_at: now,
          })
          .eq('id', 'global');

        if (updErr) throw new Error(updErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'UPDATE_MINING_RATES',
          targetType: 'config',
          targetId: 'mining_rates',
          summary: `Updated daily mining rates for ${Object.keys(sanitized).length} NFT level(s).`,
        });

        return jsonResponse(req, { rates: sanitized });
      }

      case 'run_mining_accrual': {
        const { data: settings } = await supabaseAdmin
          .from('app_settings')
          .select('mining_rates, mining_token_symbol')
          .eq('id', 'global')
          .single();

        const rates = (settings?.mining_rates || {}) as Record<string, number>;
        const symbol = String(settings?.mining_token_symbol || 'ROXEN').trim().slice(0, 24) || 'ROXEN';

        const { data: activeUsers, error: usersErr } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('account_status', 'ACTIVE')
          .eq('duo_status', 'ACTIVE');

        if (usersErr) throw new Error(usersErr.message);

        const nowMs = Date.now();
        const DAY_MS = 24 * 60 * 60 * 1000;
        let accruedUsers = 0;
        let unlockedUsers = 0;
        let totalTokensAccrued = 0;
        let skippedUnconfigured = 0;
        const ledgerInserts: Array<Record<string, unknown>> = [];

        for (const u of activeUsers || []) {
          const targetLevel = computeUnlockedNftLevel(Number(u.direct_partners_count || 0));
          const levelChanged = targetLevel > Number(u.nft_level || 0);
          const lastMs = u.last_mining_accrual_at
            ? new Date(String(u.last_mining_accrual_at)).getTime()
            : 0;
          const eligibleForAccrual = lastMs === 0 || nowMs - lastMs >= DAY_MS;
          const rate = rates[String(targetLevel)];

          if (levelChanged) {
            unlockedUsers++;
            ledgerInserts.push({
              tx_code: generateCode('nft'),
              user_uuid: u.id,
              numeric_user_id: u.user_id,
              type: 'NFT_LEVEL_UNLOCK',
              amount: targetLevel,
              token_symbol: 'NFT_LVL',
              status: 'COMPLETED',
              tx_hash: '',
              wallet_address: u.wallet_address || '',
              related_user_id: u.user_id,
              notes: `Automatic NFT Mining Level ${targetLevel} unlock (${u.direct_partners_count} direct partners).`,
              created_at: now,
              updated_at: now,
            });
          }

          if (eligibleForAccrual && rate !== undefined && Number(rate) > 0) {
            const numericRate = Number(rate);
            accruedUsers++;
            totalTokensAccrued = Number((totalTokensAccrued + numericRate).toFixed(6));

            await supabaseAdmin
              .from('profiles')
              .update({
                nft_level: targetLevel,
                mining_token_balance: Number(
                  (Number(u.mining_token_balance || 0) + numericRate).toFixed(6),
                ),
                last_mining_accrual_at: now,
                updated_at: now,
              })
              .eq('id', u.id);

            ledgerInserts.push({
              tx_code: generateCode('mine'),
              user_uuid: u.id,
              numeric_user_id: u.user_id,
              type: 'MINING_ACCRUAL',
              amount: numericRate,
              token_symbol: symbol,
              status: 'COMPLETED',
              tx_hash: '',
              wallet_address: u.wallet_address || '',
              related_user_id: null,
              notes: `24-hour NFT Level ${targetLevel} mining accrual.`,
              created_at: now,
              updated_at: now,
            });
          } else if (levelChanged) {
            await supabaseAdmin
              .from('profiles')
              .update({ nft_level: targetLevel, updated_at: now })
              .eq('id', u.id);
          } else if (eligibleForAccrual && (rate === undefined || Number(rate) <= 0)) {
            skippedUnconfigured++;
          }
        }

        if (ledgerInserts.length > 0) {
          await supabaseAdmin.from('transactions').insert(ledgerInserts);
        }

        if (accruedUsers > 0 || unlockedUsers > 0) {
          await writeActivityLog(supabaseAdmin, {
            actorUuid: adminUser.id,
            actorEmail,
            action: 'RUN_MINING_ACCRUAL',
            targetType: 'mining',
            targetId: 'cycle',
            summary: `Accrued ${totalTokensAccrued} ${symbol} across ${accruedUsers} user(s); unlocked ${unlockedUsers} NFT level upgrade(s).`,
          });
        }

        return jsonResponse(req, {
          accruedUsers,
          unlockedUsers,
          totalTokensAccrued,
          skippedUnconfigured,
        });
      }

      case 'save_airdrop_campaign': {
        const c = (body.campaign || {}) as Record<string, unknown>;
        const existingCode = String(c.campaignId || '').trim();
        const isNew = !existingCode;
        const campaignCode = existingCode || generateCode('air');
        const title = String(c.title || '').trim().slice(0, 100);
        if (!title) {
          return jsonResponse(req, { error: 'Campaign title is required.' }, 400);
        }

        const allocRaw = c.allocationPerReferral;
        const alloc =
          allocRaw === null || allocRaw === undefined || allocRaw === ''
            ? null
            : Math.max(0, Number(allocRaw));

        const statusVal = String(c.status || 'DRAFT').toUpperCase();
        const safeStatus =
          statusVal === 'ACTIVE' || statusVal === 'ENDED' ? statusVal : 'DRAFT';

        const rowPayload = {
          campaign_code: campaignCode,
          title,
          token_symbol: String(c.tokenSymbol || '').trim().slice(0, 24),
          allocation_per_referral: alloc,
          min_direct_referrals: Math.max(0, Math.floor(Number(c.minDirectReferrals || 0))),
          require_duo_active: Boolean(c.requireDuoActive),
          start_date: String(c.startDate || '').slice(0, 40),
          end_date: String(c.endDate || '').slice(0, 40),
          status: safeStatus,
          notes: String(c.notes || '').trim().slice(0, 400),
          updated_at: now,
        };

        if (isNew) {
          const { error: insErr } = await supabaseAdmin
            .from('airdrop_campaigns')
            .insert({ ...rowPayload, created_at: now });
          if (insErr) throw new Error(insErr.message);
        } else {
          const { error: updErr } = await supabaseAdmin
            .from('airdrop_campaigns')
            .update(rowPayload)
            .eq('campaign_code', campaignCode);
          if (updErr) throw new Error(updErr.message);
        }

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: isNew ? 'CREATE_AIRDROP_CAMPAIGN' : 'UPDATE_AIRDROP_CAMPAIGN',
          targetType: 'airdrop_campaign',
          targetId: campaignCode,
          summary: `${isNew ? 'Created' : 'Updated'} airdrop campaign "${title}" (${safeStatus}).`,
        });

        return jsonResponse(req, { campaignId: campaignCode });
      }

      case 'sync_airdrop_entitlements': {
        const campaignCode = String(body.campaignId || '').trim();
        if (!campaignCode) {
          return jsonResponse(req, { error: 'Campaign code is required.' }, 400);
        }

        const { data: camp, error: campErr } = await supabaseAdmin
          .from('airdrop_campaigns')
          .select('*')
          .eq('campaign_code', campaignCode)
          .single();

        if (campErr || !camp) {
          return jsonResponse(req, { error: 'Airdrop campaign not found.' }, 404);
        }

        const alloc = Number(camp.allocation_per_referral);
        if (!Number.isFinite(alloc) || alloc <= 0) {
          return jsonResponse(
            req,
            { error: 'Configure a positive allocation per eligible referral before syncing.' },
            400,
          );
        }

        const { data: allUsers } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('account_status', 'ACTIVE');

        let updatedCount = 0;
        const txInserts: Array<Record<string, unknown>> = [];

        for (const u of allUsers || []) {
          if (camp.require_duo_active && u.duo_status !== 'ACTIVE') continue;
          if (Number(u.direct_partners_count || 0) < Number(camp.min_direct_referrals || 0)) {
            continue;
          }

          const entitlement = Number((Number(u.direct_partners_count) * alloc).toFixed(6));
          if (entitlement === Number(u.airdrop_eligible_balance || 0)) continue;

          updatedCount++;
          await supabaseAdmin
            .from('profiles')
            .update({ airdrop_eligible_balance: entitlement, updated_at: now })
            .eq('id', u.id);

          txInserts.push({
            tx_code: generateCode('airtx'),
            user_uuid: u.id,
            numeric_user_id: u.user_id,
            type: 'AIRDROP_ALLOCATION',
            amount: entitlement,
            token_symbol: String(camp.token_symbol || 'AIRDROP').slice(0, 24) || 'AIRDROP',
            status: 'COMPLETED',
            tx_hash: '',
            wallet_address: u.wallet_address || '',
            related_user_id: null,
            notes: `Campaign "${camp.title}": ${u.direct_partners_count} eligible direct referrals.`.slice(
              0,
              300,
            ),
            created_at: now,
            updated_at: now,
          });
        }

        if (txInserts.length > 0) {
          await supabaseAdmin.from('transactions').insert(txInserts);
          await writeActivityLog(supabaseAdmin, {
            actorUuid: adminUser.id,
            actorEmail,
            action: 'SYNC_AIRDROP_ENTITLEMENTS',
            targetType: 'airdrop_campaign',
            targetId: campaignCode,
            summary: `Updated airdrop entitlements for ${updatedCount} eligible member(s).`,
          });
        }

        return jsonResponse(req, { updatedCount });
      }

      case 'create_reward_period': {
        const label = String(body.label || '').trim().slice(0, 80);
        const startDate = String(body.startDate || '').slice(0, 40);
        const endDate = String(body.endDate || '').slice(0, 40);
        const amount = Number(body.availableDistributionAmount);

        if (!label || !Number.isFinite(amount) || amount <= 0) {
          return jsonResponse(
            req,
            { error: 'Period label and a positive distribution amount are required.' },
            400,
          );
        }

        const { data: settings, error: setErr } = await supabaseAdmin
          .from('app_settings')
          .select('available_pool_balance, reward_token_symbol')
          .eq('id', 'global')
          .single();

        if (setErr || !settings) throw new Error('Pool settings not found.');
        const availablePool = Number(settings.available_pool_balance || 0);
        if (amount > availablePool) {
          return jsonResponse(
            req,
            {
              error: `Cannot distribute ${amount} GRAM — verified Pool Wallet balance is only ${availablePool} GRAM.`,
            },
            400,
          );
        }

        const { data: eligibleUsers, error: uErr } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('account_status', 'ACTIVE')
          .gt('mining_token_balance', 0);

        if (uErr) throw new Error(uErr.message);

        const totalMiningTokens = (eligibleUsers || []).reduce(
          (sum, u) => sum + Number(u.mining_token_balance || 0),
          0,
        );

        const periodCode = generateCode('per');
        const { data: insertedPeriod, error: pErr } = await supabaseAdmin
          .from('reward_periods')
          .insert({
            period_code: periodCode,
            label,
            start_date: startDate,
            end_date: endDate,
            available_distribution_amount: amount,
            total_eligible_mining_tokens: Number(totalMiningTokens.toFixed(6)),
            participating_users_count: (eligibleUsers || []).length,
            status: 'CALCULATED',
            created_at: now,
            updated_at: now,
          })
          .select('*')
          .single();

        if (pErr || !insertedPeriod) throw new Error(pErr?.message || 'Failed to create period.');

        const payoutRows = (eligibleUsers || []).map((u) => ({
          payout_code: generateCode('pay'),
          period_id: insertedPeriod.id,
          period_code: periodCode,
          period_label: label,
          user_uuid: u.id,
          numeric_user_id: u.user_id,
          display_name: u.display_name,
          eligible_mining_tokens: Number(u.mining_token_balance),
          total_pool_mining_tokens: Number(totalMiningTokens.toFixed(6)),
          available_gram_pool: amount,
          calculated_gram_reward: calculateProportionalReward(
            Number(u.mining_token_balance),
            totalMiningTokens,
            amount,
          ),
          status: 'CALCULATED',
          tx_hash: '',
          created_at: now,
          updated_at: now,
        }));

        if (payoutRows.length > 0) {
          await supabaseAdmin.from('reward_payouts').insert(payoutRows);
        }

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'CREATE_REWARD_PERIOD',
          targetType: 'reward_period',
          targetId: periodCode,
          summary: `Calculated 30-day period "${label}" (${amount} GRAM across ${(eligibleUsers || []).length} user(s)).`,
        });

        return jsonResponse(req, {
          periodId: periodCode,
          payoutsCount: payoutRows.length,
          totalMiningTokens,
        });
      }

      case 'distribute_reward_period': {
        const periodCode = String(body.periodId || '').trim();
        const txHash = String(body.txHash || '').trim().slice(0, 140);
        if (!periodCode) {
          return jsonResponse(req, { error: 'Period ID is required.' }, 400);
        }

        const { data: period, error: pErr } = await supabaseAdmin
          .from('reward_periods')
          .select('*')
          .eq('period_code', periodCode)
          .single();

        if (pErr || !period) {
          return jsonResponse(req, { error: 'Reward period not found.' }, 404);
        }
        if (period.status === 'DISTRIBUTED') {
          return jsonResponse(
            req,
            { error: 'This reward period has already been distributed. Double payout blocked.' },
            409,
          );
        }

        const { data: payouts } = await supabaseAdmin
          .from('reward_payouts')
          .select('*')
          .eq('period_id', period.id)
          .neq('status', 'PAID');

        const pendingPayouts = payouts || [];
        const totalPayoutSum = pendingPayouts.reduce(
          (acc, p) => acc + Number(p.calculated_gram_reward || 0),
          0,
        );

        const { data: settings } = await supabaseAdmin
          .from('app_settings')
          .select('available_pool_balance, total_gram_distributed, reward_token_symbol')
          .eq('id', 'global')
          .single();

        const availablePool = Number(settings?.available_pool_balance || 0);
        if (totalPayoutSum > availablePool) {
          return jsonResponse(
            req,
            {
              error: `Total payout (${totalPayoutSum} GRAM) exceeds verified pool balance (${availablePool} GRAM).`,
            },
            400,
          );
        }

        const symbol =
          String(settings?.reward_token_symbol || 'GRAM').trim().toUpperCase() === 'XROCK'
            ? 'GRAM'
            : String(settings?.reward_token_symbol || 'GRAM').trim();

        const txInserts: Array<Record<string, unknown>> = [];

        for (const p of pendingPayouts) {
          const reward = Number(p.calculated_gram_reward || 0);
          const { data: userRow } = await supabaseAdmin
            .from('profiles')
            .select('id, user_id, gram_balance, wallet_address')
            .eq('id', p.user_uuid)
            .maybeSingle();

          if (!userRow) continue;

          await supabaseAdmin
            .from('reward_payouts')
            .update({ status: 'PAID', tx_hash: txHash, updated_at: now })
            .eq('id', p.id);

          await supabaseAdmin
            .from('profiles')
            .update({
              gram_balance: Number((Number(userRow.gram_balance || 0) + reward).toFixed(6)),
              updated_at: now,
            })
            .eq('id', userRow.id);

          txInserts.push({
            tx_code: generateCode('rew'),
            user_uuid: userRow.id,
            numeric_user_id: userRow.user_id,
            type: 'XROCK_REWARD',
            amount: reward,
            token_symbol: symbol,
            status: 'COMPLETED',
            tx_hash: txHash,
            wallet_address: userRow.wallet_address || '',
            related_user_id: null,
            notes: `30-day proportional ${symbol} reward for "${period.label}".`.slice(0, 300),
            created_at: now,
            updated_at: now,
          });
        }

        if (txInserts.length > 0) {
          await supabaseAdmin.from('transactions').insert(txInserts);
        }

        await supabaseAdmin
          .from('reward_periods')
          .update({
            status: 'DISTRIBUTED',
            approved_by_uuid: adminUser.id,
            updated_at: now,
          })
          .eq('id', period.id);

        await supabaseAdmin
          .from('app_settings')
          .update({
            available_pool_balance: Number(Math.max(0, availablePool - totalPayoutSum).toFixed(6)),
            total_gram_distributed: Number(
              (Number(settings?.total_gram_distributed || 0) + totalPayoutSum).toFixed(6),
            ),
            updated_by_uuid: adminUser.id,
            updated_at: now,
          })
          .eq('id', 'global');

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'DISTRIBUTE_REWARD_PERIOD',
          targetType: 'reward_period',
          targetId: periodCode,
          summary: `Distributed ${totalPayoutSum.toFixed(4)} ${symbol} for period "${period.label}" across ${pendingPayouts.length} member(s).`,
        });

        return jsonResponse(req, { ok: true });
      }

      case 'record_payout_hash': {
        const txCode = String(body.txCode || '').trim();
        const payoutTxHash = String(body.payoutTxHash || '').trim().slice(0, 128);
        if (!txCode || payoutTxHash.length < 8) {
          return jsonResponse(
            req,
            { error: 'Transaction code and valid on-chain payout hash are required.' },
            400,
          );
        }

        const { data: txRow, error: txErr } = await supabaseAdmin
          .from('transactions')
          .select('*')
          .eq('tx_code', txCode)
          .single();

        if (txErr || !txRow) {
          return jsonResponse(req, { error: 'Transaction record not found.' }, 404);
        }

        const note = `Direct ${txRow.token_symbol} wallet payout confirmed (${payoutTxHash}).`.slice(
          0,
          300,
        );
        const { error: updErr } = await supabaseAdmin
          .from('transactions')
          .update({
            tx_hash: payoutTxHash,
            status: 'COMPLETED',
            notes: note,
            updated_at: now,
          })
          .eq('tx_code', txCode);

        if (updErr) throw new Error(updErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'RECORD_DIRECT_WALLET_PAYOUT',
          targetType: 'transaction',
          targetId: txCode,
          summary: `Recorded on-chain ${txRow.amount} ${txRow.token_symbol} direct wallet payout for User ID ${txRow.numeric_user_id} (${payoutTxHash}).`,
        });

        return jsonResponse(req, { ok: true });
      }

      case 'grant_admin_role': {
        const isConfirmedOwner =
          actorEmail.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL &&
          Boolean(adminUser.email_confirmed_at);
        if (role !== 'SUPER_ADMIN' && !isConfirmedOwner) {
          return jsonResponse(
            req,
            { error: 'Only SUPER_ADMIN may grant administrative roles.' },
            403,
          );
        }

        let targetUid = String(body.uid || '').trim();
        const targetEmail = String(body.email || '').trim().toLowerCase().slice(0, 200);
        const targetRole = String(body.role || 'ADMIN').toUpperCase();
        if (!['SUPER_ADMIN', 'ADMIN', 'AUDITOR'].includes(targetRole)) {
          return jsonResponse(req, { error: 'Invalid admin role requested.' }, 400);
        }

        if (!targetUid && targetEmail) {
          const { data: listed } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 });
          const matched = listed?.users?.find(
            (u) => (u.email || '').toLowerCase() === targetEmail,
          );
          if (!matched) {
            return jsonResponse(
              req,
              { error: `No Supabase Auth user found for email ${targetEmail}. Have them sign in first or provide their Supabase User UUID.` },
              404,
            );
          }
          targetUid = matched.id;
        }

        if (!UUID_REGEX.test(targetUid) || !targetEmail) {
          return jsonResponse(
            req,
            { error: 'Valid Supabase Auth UUID and email address are required.' },
            400,
          );
        }

        const { error: upsertErr } = await supabaseAdmin.from('admin_roles').upsert({
          user_uuid: targetUid,
          email: targetEmail,
          role: targetRole,
          granted_by_uuid: adminUser.id,
          updated_at: now,
        });

        if (upsertErr) throw new Error(upsertErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'GRANT_ADMIN_ROLE',
          targetType: 'admin',
          targetId: targetUid,
          summary: `Granted ${targetRole} role to ${targetEmail} (${targetUid}).`,
        });

        return jsonResponse(req, { ok: true, uid: targetUid });
      }

      case 'revoke_admin_role': {
        const isConfirmedOwner =
          actorEmail.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL &&
          Boolean(adminUser.email_confirmed_at);
        if (role !== 'SUPER_ADMIN' && !isConfirmedOwner) {
          return jsonResponse(
            req,
            { error: 'Only SUPER_ADMIN may revoke administrative roles.' },
            403,
          );
        }

        const targetUid = String(body.uid || '').trim();
        const targetEmail = String(body.email || '').trim();
        if (!UUID_REGEX.test(targetUid)) {
          return jsonResponse(req, { error: 'Invalid target admin UUID.' }, 400);
        }
        if (targetUid === adminUser.id || targetEmail.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL) {
          return jsonResponse(
            req,
            { error: 'Cannot revoke owner or active session administrator access.' },
            400,
          );
        }

        const { error: delErr } = await supabaseAdmin
          .from('admin_roles')
          .delete()
          .eq('user_uuid', targetUid);

        if (delErr) throw new Error(delErr.message);

        await writeActivityLog(supabaseAdmin, {
          actorUuid: adminUser.id,
          actorEmail,
          action: 'REVOKE_ADMIN_ROLE',
          targetType: 'admin',
          targetId: targetUid,
          summary: `Revoked Admin access from ${targetEmail || targetUid} (${targetUid}).`,
        });

        return jsonResponse(req, { ok: true });
      }

      default:
        return jsonResponse(req, { error: `Unknown admin action: ${action}` }, 400);
    }
  } catch (err) {
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Admin action failed.' },
      400,
    );
  }
});
