// Match only the named overload in the mounted decompilation. Blank comments
// and literals before balancing braces. Keep newlines for source links.
function source(texts,relative){
 const path='code/MegaCrit/sts2/Core/'+relative+'.cs'
 const code=(texts.get(path)??'').replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|@"(?:[^"]|"")*"|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'/g,
  part=>part.replace(/[^\n]/g,' '))
 return signature=>{
  const start=code.indexOf(signature)
  if(start<0||code.lastIndexOf(signature)!==start)return null
  const open=code.indexOf('{',start)
  if(open<0||/[;{}]|=>/.test(code.slice(start,open)))return null
  let depth=1,end=open+1
  for(;end<code.length&&depth;end++){
   if(code[end]==='{')depth++
   if(code[end]==='}')depth--
  }
  if(depth)return null
  const lines=code.slice(open+1,end-1).split('\n')
  const first=code.slice(0,open).split('\n').length
  return {path,lines,first}
 }
}

export function combatEvidence(texts,hookRows=[]){
 const command=source(texts,'Commands/CreatureCmd')
 const creature=source(texts,'Entities/Creatures/Creature')
 const hook=source(texts,'Hooks/Hook')
 const attack=source(texts,'Commands/Builders/AttackCommand')('Task<AttackCommand> Execute(')
 const damage=command('Damage(PlayerChoiceContext choiceContext, IEnumerable<Creature>? targets, decimal amount, ValueProp props, Creature? dealer, CardModel? cardSource')
 const groups=[]
 let count=0
 function group(key,title){
  const steps=[]
  groups.push({key,title,steps})
  return (method,anchors)=>{
   if(!method)return
   const {path,lines,first}=method
   // Optional surrounding code disambiguates repeated calls and verifies
   // conditions. Link the statement itself, even when it has a guard.
   const found=[]
   for(const [needle,label,context,forwardOnly=false] of anchors){
    const candidates=[]
    for(let i=0;i<lines.length;i++){
     if(!lines[i].includes(needle))continue
     if(context){
      const from=forwardOnly?i:Math.max(0,i-4)
      if(!lines.slice(from,i+4).join(' ').replace(/\s+/g,' ').includes(context))continue
     }
     candidates.push(i)
     if(candidates.length>1||lines[i].lastIndexOf(needle)!==lines[i].indexOf(needle)){
      candidates.length=0
      break
     }
    }
    if(candidates.length!==1)continue
    const i=candidates[0],step={label,path,line:first+i}
    const call=needle.match(/\bHook\.(\w+)\(/)
    if(call){
     step.hook=call[1]
     const matches=hookRows.filter(r=>r.group==='Hook 分发'&&r.name==='Hook.'+step.hook)
     if(matches.length===1&&matches[0].id){
      const {id,name,group}=matches[0]
      step.jump={section:'hooks',id,name,group}
     }
    }
    found.push(step)
   }
   steps.push(...found.sort((a,b)=>a.line-b.line))
   count+=found.length
  }
 }
 const hits=group('attack','攻击与多段命中')
 hits(attack,[
  ['if (CombatManager.Instance.IsOverOrEnding && (combatState == null || combatState.IsLiveCombat()))','战斗结束或收尾时，无状态或实战直接返回','{ return this; }'],
  ['if (Attacker.IsDead)','攻击者已死，提前返回','if (Attacker.IsDead) { return this; }'],
  ['await Hook.BeforeAttack(','整次攻击开始'],
  ['Hook.ModifyAttackHitCount(','修正命中次数'],
  ['for (int i = 0; (decimal)i < attackCount; i++)','每段重复结算'],
  ['if (Attacker.IsDead)','攻击者中途死亡，结束循环','if (Attacker.IsDead) { break; }'],
  ['where c.IsAlive','每段重选存活目标'],
  ['if (validTargets.Count == 0 && combatState.IsLiveCombat())','实战无目标，结束循环','{ break; }'],
  ['singleTarget = ((validTargets.Count != 1) ? null : validTargets[0]);','非随机攻击仅在剩一个目标时取单体'],
  ['r.Receiver != c','禁止重复随机命中时排除此前接收者','if (!_doesRandomTargetingAllowDuplicates)'],
  ['singleTarget = combatTargets.NextItem(validTargets);','随机攻击抽取一个目标'],
  ['await _beforeDamage();','若已指定，先执行该段伤害前回调'],
  ['AddResultsInternal(await CreatureCmd.Damage(','每段调用伤害命令，收集返回结果'],
  ['History.CreatureAttacked(','循环结束后记录整次攻击'],
  ['await Hook.AfterAttack(','整次攻击结束']
 ])
 const hit=group('damage','逐目标修正与抵挡')
 hit(damage,[
  ['return Array.Empty<DamageResult>();','目标集合为 null，返回空结果','if (targets == null)'],
  ['return targets.Select((Creature t) => new DamageResult(t, props))','来源已死，每个目标只建空结果','if (dealer != null && dealer.IsDead)'],
  ['if (targetList.Count == 0)','集合为空，提前返回','{ return results; }'],
  ['foreach (Creature originalTarget in targetList)','按原目标逐个结算'],
  ['if (originalTarget.IsDead)','跳过已死目标','{ continue; }'],
  ['Hook.ModifyDamage(','以实际命中模式应用全部伤害修正','ModifyDamageHookType.All, CardPreviewMode.None'],
  ['await Hook.AfterModifyingDamageAmount(','通知伤害修正来源'],
  ['await Hook.BeforeDamageReceived(','受伤前回调，此时尚未扣格挡'],
  ['originalTarget.PetOwner?.Creature ?? originalTarget','宠物使用主人的格挡，否则用自身格挡'],
  ['creature.DamageBlockInternal(modifiedAmount, props)','结算抵挡量']
 ])
 hit(creature('decimal DamageBlockInternal('),[
  ['props.HasFlag(ValueProp.Unblockable) ? 0m : Math.Min(Block, amount)','不可格挡时抵挡为零，否则取较小值'],
  ['Block -= (int)num;','按整数扣格挡，返回原抵挡量','return num;']
 ])
 const hp=group('hp','生命损失与伤害转移')
 hp(damage,[
  ['Hook.ModifyHpLost(runState, combatState, originalTarget, Math.Max(modifiedAmount - blockedDamage, 0m)','抵挡后最低为零，原目标进入 BeforeOsty','HpLossHookPhase.BeforeOsty'],
  ['await Hook.AfterModifyingHpLostBeforeOsty(','通知转移前修正来源'],
  ['Hook.ModifyUnblockedDamageTarget(','有战斗状态才重选承伤者，否则保留原目标','combatState == null) ? originalTarget'],
  ['Hook.ModifyHpLost(runState, combatState, unblockedDamageTarget,','承伤者进入 AfterOsty','HpLossHookPhase.AfterOsty'],
  ['await Hook.AfterModifyingHpLostAfterOsty(','通知承伤者的修正来源','unblockedDamageTarget.LoseHpInternal(',true],
  ['unblockedDamageTarget.LoseHpInternal(unblockedDamage, props)','先扣承伤者生命'],
  ['originalTarget.Block <= 0 && blockedDamage > 0m','按原目标剩余格挡与抵挡量判定破挡'],
  ['bool wasFullyBlocked = !props.HasFlag(ValueProp.Unblockable) && (blockedDamage > 0m || originalTarget.Block > 0) && (int)unblockedDamage == 0','可抵挡、有格挡或抵挡量且整数损血为零才算全挡'],
  ['if (originalTarget == unblockedDamageTarget)','未转移时直接写入格挡结果'],
  ['Hook.ModifyHpLost(runState, combatState, originalTarget, unblockedDamageResult.OverkillDamage','转移时对溢出量再做原目标 AfterOsty 修正','HpLossHookPhase.AfterOsty'],
  ['await Hook.AfterModifyingHpLostAfterOsty(','转移分支再次通知修正来源','originalTarget.LoseHpInternal(originalTargetDamage',true],
  ['originalTarget.LoseHpInternal(originalTargetDamage, props)','修正后为正才扣原目标生命，否则新建空结果','!(originalTargetDamage > 0m)'],
  ['damageResults.Add(damageResult);','转移分支追加原目标结果']
 ])
 hp(creature('DamageResult LoseHpInternal('),[
  ['CurrentHp > 0 && amount >= (decimal)CurrentHp','扣血内部先判断是否致死'],
  ['(int)Math.Clamp(amount, 0m, 999999999m)','损失量限幅后取整数'],
  ['CurrentHp = Math.Max(CurrentHp - num, 0);','生命最低为零'],
  ['UnblockedDamage = currentHp - CurrentHp','实际损血取生命差额'],
  ['OverkillDamage = (flag ? Math.Max(num - currentHp, 0) : 0)','仅致死时计算溢出']
 ])
 const results=group('results','结果汇总与回调')
 results(damage,[
  ['foreach (DamageResult item in damageResults)','每个目标内部逐条处理结果'],
  ['History.DamageReceived(','仅在战斗进行且未收尾时记入历史','IsInProgress && !CombatManager.Instance.IsEnding'],
  ['if (item.WasFullyBlocked)','全挡跳过本轮受击表现，结果仍保留','{ continue; }'],
  ['results.AddRange(damageResults);','并入本次伤害的结果列表'],
  ['foreach (DamageResult unblockedDamageResult in results)','全部目标处理后，逐条遍历汇总结果'],
  ['Creature originalTarget = unblockedDamageResult.Receiver;','此处 originalTarget 指结果接收者'],
  ['await Hook.AfterBlockBroken(','仅破挡时通知','if (unblockedDamageResult.WasBlockBroken)'],
  ['await Hook.AfterCurrentHpChanged(','仅实际损血大于零时通知','if (unblockedDamageResult.UnblockedDamage > 0)'],
  ['await Hook.AfterDamageGiven(','有战斗状态才通知造成伤害','if (combatState != null)'],
  ['await Hook.AfterDamageReceived(','未致死或接收者已不再死亡，通知受到伤害','if (!unblockedDamageResult.WasTargetKilled || !originalTarget.IsDead)'],
  ['killedCreatures.Add(originalTarget);','致死且仍死亡，跳过受伤后回调并排队','else { killedCreatures.Add(originalTarget);'],
  ['await Kill(killedCreatures);','汇总循环结束后批量处理死亡']
 ])
 const death=group('death','死亡判定与阻止死亡')
 const kill=command('Task Kill(IReadOnlyCollection<Creature> creatures,')
 death(kill,[
  ['if (creatures.Count == 0)','死亡列表为空直接返回','{ return; }'],
  ['await KillWithoutCheckingWinCondition(item, force);','逐个处理死亡，暂缓胜负检查','foreach (Creature item in creatures.ToList())']
 ])
 death(command('Task KillWithoutCheckingWinCondition('),[
  ['if ((creature.CombatState == null && !creature.IsPlayer) || (creature.CombatState != null && !creature.CombatState.IsLiveCombat()))','非玩家缺战斗状态或非实战，提前返回','{ return; }'],
  ['await Heal(creature, 1m);','多人战外非强制击杀玩家时治疗并返回','creature.Player.RunState.Players.Count > 1 && !force'],
  ['creature.LoseHpInternal(currentHp,','仍有生命时先清零','if (currentHp > 0)'],
  ['await Hook.AfterCurrentHpChanged(runState, creature.CombatState, creature, -currentHp)','清零后通知生命变化'],
  ['await Hook.BeforeDeath(','死亡前回调'],
  ['force || creature.MaxHp <= 0 || Hook.ShouldDie(','强制死亡或生命上限非正时跳过判定，直接进入死亡分支'],
  ['creature.InvokeDiedEvent();','死亡分支触发死亡事件'],
  ['combatState != null && Hook.ShouldCreatureBeRemovedFromCombatAfterDeath(','有战斗状态时判定是否移除'],
  ['await Hook.AfterDeath(runState, combatState, creature, wasRemovalPrevented: false','死亡分支通知，阻止标记为假'],
  ['creature.RemoveAllPowersAfterDeath();','死亡后清理能力'],
  ['if (recursion >= 10)','阻止分支递归深度达到 10 时抛错','throw new InvalidOperationException('],
  ['await Hook.AfterDeath(runState, combatState, creature, wasRemovalPrevented: true','阻止分支也通知，阻止标记为真'],
  ['await Hook.AfterPreventingDeath(','通知阻止死亡的来源'],
  ['await KillWithoutCheckingWinCondition(creature, force, recursion + 1);','仍死亡则递归重试','if (creature.IsDead)']
 ])
 death(kill,[
  ['if (!RunManager.Instance.IsInProgress || RunManager.Instance.IsCleaningUp)','循环后，冒险未进行或清理中则返回','{ return; }'],
  ['CombatManager.Instance.LoseCombat();','战斗中玩家全灭则战败','runState.Players.All((Player p) => p.Creature.IsDead)']
 ])
 const block=group('block','获得与主动失去格挡')
 const gain=command('GainBlock(Creature creature, decimal amount,')
 block(gain,[
  ['if (CombatManager.Instance.IsOverOrEnding)','战斗收尾或结束，返回零','{ return 0m; }'],
  ['if (creature.IsDead)','已死则返回零','{ return 0m; }'],
  ['await Hook.BeforeBlockGained(','获得格挡前回调'],
  ['Hook.ModifyBlock(','计算格挡修正'],
  ['modifiedAmount = Math.Max(modifiedAmount, 0m);','格挡增量最低为零'],
  ['await Hook.AfterModifyingBlockAmount(','通知格挡修正来源'],
  ['creature.GainBlockInternal(modifiedAmount);','增量为正才写入格挡','if (modifiedAmount > 0m)']
 ])
 block(creature('void GainBlockInternal('),[
  ['Block = (int)Math.Min((decimal)Block + amount, 999999999m);','格挡总量封顶后取整数']
 ])
 block(gain,[
  ['History.BlockGained(','按整数增量记录历史'],
  ['await Hook.AfterBlockGained(','正值分支外通知，零增量也会触发']
 ])
 block(command('Task LoseBlock('),[
  ['if (!CombatManager.Instance.IsOverOrEnding && !target.IsDead && !(amount <= 0m))','主动失去格挡要求战斗未结束或收尾、目标存活、数量为正'],
  ['target.LoseBlockInternal(amount);','直接扣格挡'],
  ['await Hook.AfterBlockBroken(','格挡从正值降至零时通知破挡','if (block > 0 && target.Block <= 0)']
 ])
 const modifiers=group('modifiers','伤害、损血与格挡的修正顺序')
 const modify=hook('decimal ModifyDamage(')
 modifiers(modify,[
  ['num += cardSource.Enchantment.EnchantDamageAdditive(','伤害有对应标志时先算附魔加值'],
  ['num *= cardSource.Enchantment.EnchantDamageMultiplicative(','再按标志算附魔倍率'],
  ['num = ModifyDamageInternal(runState, combatState, target,','实际目标进入内部伤害修正']
 ])
 modifiers(hook('decimal ModifyDamageInternal('),[
  ['item.ModifyDamageAdditive(','启用加法时依次累加监听器返回值','num += num2;'],
  ['item2.ModifyDamageMultiplicative(','启用乘法时依次乘以监听器倍率','num *= num3;'],
  ['item3.ModifyDamageCap(','启用封顶时逐个比较上限','if (num5 < num4)']
 ])
 modifiers(modify,[['return Math.Max(0m, num);','最终伤害最低为零']])
 modifiers(hook('decimal ModifyHpLost('),[
  ['item.ModifyHpLostBeforeOsty(','转移前常规修正'],
  ['item2.ModifyHpLostBeforeOstyLate(','转移前后期修正'],
  ['item3.ModifyHpLostAfterOsty(','转移后常规修正'],
  ['item4.ModifyHpLostAfterOstyLate(','转移后后期修正']
 ])
 modifiers(hook('decimal ModifyBlock('),[
  ['num += enchantment.EnchantBlockAdditive(','格挡先算附魔加值'],
  ['num *= enchantment.EnchantBlockMultiplicative(','再算附魔倍率'],
  ['item.ModifyBlockAdditive(','逐个监听器累加格挡','num += num2;'],
  ['item2.ModifyBlockMultiplicative(','逐个监听器应用格挡倍率','num *= num3;'],
  ['return Math.Max(0m, num);','修正后的格挡最低为零']
 ])
 return {groups:groups.filter(g=>g.steps.length),count}
}
