import {isResource,readsStatus,readLevelCode,isPower,noAmount,statusCode} from './flow-status.mjs'
import {afterPlay,checkedFlow,choice,flowHost} from './flow-model.mjs'

// STS2 v0.111.1. The preview is a class member, independent of the file's usings.
const core='global::MegaCrit.Sts2.Core'
const commands=core+'.Commands'
const prefs=core+'.CardSelection.CardSelectorPrefs'
const enumerable='global::System.Linq.Enumerable'
const task='global::System.Threading.Tasks.Task'
const context=core+'.GameActions.Multiplayer.PlayerChoiceContext choiceContext'
const signatures={
  played:`public override async ${task} AfterCardPlayed(${context}, ${core}.Entities.Cards.CardPlay cardPlay)`,
  play:`protected override async ${task} OnPlay(${context}, ${core}.Entities.Cards.CardPlay cardPlay)`,
  turn:`public override async ${task} AfterPlayerTurnStart(${context}, ${core}.Entities.Players.Player player)`,
  end:`public override async ${task} BeforeSideTurnEnd(${context}, ${core}.Combat.CombatSide side, global::System.Collections.Generic.IEnumerable<${core}.Entities.Creatures.Creature> participants)`
}

function predicate({condition,threshold}){
  switch(condition){
    case 'always':return ''
    case 'noBlock':return 'self.Block == 0'
    case 'half':return '2L * self.CurrentHp <= self.MaxHp'
    case 'guarded':return `self.Block >= ${threshold}`
    case 'powerAtLeast':return `flowStacks >= ${threshold}`
    case 'counter':return `counter >= ${threshold}`
    case 'targetAlive':return 'cardPlay.Target is { IsAlive: true }'
    default:throw Error('无法生成该条件。')
  }
}

function amountExpression({basis,amount}){
  if(basis==='fixed')return String(amount)
  const source={powerLevel:'flowStacks',counter:'counter',block:'self.Block',missing:'(long)self.MaxHp - self.CurrentHp',stacks:'global::System.Math.Max(0, this.Amount)'}[basis]
  return `(int)global::System.Math.Clamp(${source} + ${amount}L, 0L, 99999L)`
}

function chooseCard({action,otherwise},owner){
  const discard=action==='discard'
  const verb=discard?'Discard':'Exhaust'
  const selector=discard?'FromHandForDiscard':'FromHand'
  return [
    `var prefs = new ${prefs}(${prefs}.${verb}SelectionPrompt, 1);`,
    `var cards = await ${commands}.CardSelectCmd.${selector}(choiceContext, ${owner}, prefs, null, this);`,
    `var selected = ${enumerable}.FirstOrDefault(cards);`,
    `if (selected is null) ${otherwise==='stop'?'return':'break'};`,
    'if (self.IsDead) return;',
    `await ${commands}.CardCmd.${verb}(choiceContext, selected);`
  ]
}

function actionLines(step,trigger){
  if(isPower(step.action))return statusCode(step,trigger)
  const owner=flowHost[trigger]==='PowerModel'?'flowPlayer':'Owner'
  switch(step.action){
    case 'attack':return [
      'if (cardPlay.Target is not { IsAlive: true, IsEnemy: true } target) break;',
      `await ${commands}.DamageCmd.Attack(amount).FromCard(this, cardPlay).Targeting(target).Execute(choiceContext);`
    ]
    case 'block':return [`await ${commands}.CreatureCmd.GainBlock(self, amount, ${core}.ValueProps.ValueProp.${trigger==='play'?'Move, cardPlay':'Unpowered, null'});`]
    case 'draw':return [`await ${commands}.CardPileCmd.Draw(choiceContext, amount, ${owner});`]
    case 'heal':return [`await ${commands}.CreatureCmd.Heal(self, amount);`]
    case 'energy':return [`await ${commands}.PlayerCmd.GainEnergy(amount, ${owner});`]
    case 'discard':
    case 'exhaust':return chooseCard(step,owner)
    default:throw Error('无法生成该动作。')
  }
}

export function resourcePlayGate(flow){
 const {trigger,steps:[s]}=checkedFlow(flow)
 if(trigger!=='play'||s.action!=='spendResource'||s.condition!=='always')return ''
 return '/* studio-cost */ protected override bool IsPlayable => IsMutable && base.IsPlayable && Owner?.GetRelic<global::'+s.resource+'>()?.CanSpend('+s.slot+', '+s.amount+') == true;'
}

function resourceCommand(step,trigger){
 const player=flowHost[trigger]==='PowerModel'?'flowPlayer':'Owner'
 const {action,slot,amount,resource}=step
 const lines=['        var currentPower = '+player+'.GetRelic<global::'+resource+'>();',
  '        if (currentPower is null) return;']
 if(action==='gainResource')lines.push('        currentPower.Gain('+slot+', '+amount+');')
 else if(action==='spendResource')lines.push('        if (!currentPower.TrySpend('+slot+', '+amount+')) return;')
 else lines.push('        if (!currentPower.TrySwitch('+slot+')) return;')
 return lines
}

export function flowCode(flow){
  const {trigger,steps,cardType}=checkedFlow(flow)
  const hook=({powerPlayed:'played',powerTurn:'turn',powerEnd:'end'})[trigger]||trigger
  const lines=[signatures[hook],'{']
  if(flowHost[trigger]==='PowerModel'){
    lines.push('    var self = Owner;', '    if (self.Player is not { } flowPlayer) return;')
    if(hook!=='played')lines.push(hook==='turn'?'    if (player != flowPlayer) return;':`    if (!${enumerable}.Contains(participants, self)) return;`)
  }else{
    if(trigger==='turn')lines.push('    if (player != Owner) return;')
    if(trigger==='end')lines.push(`    if (!${enumerable}.Contains(participants, Owner.Creature)) return;`)
    lines.push('    var self = Owner.Creature;')
  }
  if(afterPlay(trigger)){
    const owner=trigger==='played'?'Owner':'flowPlayer'
    lines.push('    if (cardPlay.Card.Owner != '+owner+' || !'+core+'.Combat.CombatManager.Instance.IsInProgress) return;')
    if(cardType!=='any')lines.push('    if (cardPlay.Card.Type != '+core+'.Entities.Cards.CardType.'+cardType+') return;')
  }
  if(steps.every(s=>s.action==='store'||isResource(s.action)))lines.push('    await '+task+'.CompletedTask;')
  if(steps.some(s=>s.action==='store'||s.condition==='counter'||s.basis==='counter'))lines.push('    int counter = 0;')
  steps.forEach((step,index)=>{
    const test=predicate(step)
    const selection=choice(step.action)||noAmount(step.action)
    // Scope each snapshot to one step. Only life checks repeat with commands.
    lines.push('',`    // 步骤 ${index+1}`,'    if (self.IsDead) return;')
    const begin=lines.length
    if(readsStatus(step))lines.push('    int flowStacks = '+readLevelCode(step)+';')
    if(test)lines.push(`    if (${test})`)
    lines.push('    {')
    if(!selection&&!isResource(step.action))lines.push(`        int amount = ${amountExpression(step)};`)
    if(isResource(step.action)){
      lines.push(...resourceCommand(step,trigger))
    }else if(step.action==='store'){
      lines.push('        counter = amount;')
    }else if(step.action==='multiAttack'){
      lines.push('        if (amount > 0 && cardPlay.Target is { IsAlive: true, IsEnemy: true } target)',
        `            await ${commands}.DamageCmd.Attack(amount).FromCard(this, cardPlay).Targeting(target).WithHitCount(${step.repeat}).Execute(choiceContext);`)
    }else{
      const guard=selection?'':'amount > 0 && '
      lines.push(`        for (int i = 0; ${guard}i < ${step.repeat}; i++)`,'        {','            if (self.IsDead) return;')
      for(const line of actionLines(step,trigger))lines.push('            '+line)
      lines.push('        }')
    }
    lines.push('    }')
    if(test&&step.otherwise==='stop')lines.push('    else return;')
    if(readsStatus(step))lines.push('    {',...lines.splice(begin).map(x=>'    '+x),'    }')
  })
  return [...lines,'}'].join('\n')
}
