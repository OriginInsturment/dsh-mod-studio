// This check is shared by the editor and the generated standalone engine.
export function powerDurationIssue(power,library){
  const mode=power.durationTick
  if(mode===undefined||mode==='none')return ''
  if(mode!=='enemy'&&mode!=='owner')return '请重新选择持续时间。'
  if(library!=='base'&&library!=='ritsu')return '自动递减仅支持 BaseLib 和 RitsuLib。'
  if((power.stackType??'Counter')!=='Counter'||(power.instanceType??'None')!=='None')
    return '自动递减仅支持计数叠层（Counter）和默认合并（None）。'
  return ''
}

// Use fully qualified game types so existing imports and custom namespaces
// cannot change the signature. Never interpolate a draft value into C#.
function powerDurationHook(power,library){
  const issue=powerDurationIssue(power,library)
  if(issue)throw new StudioError('mod-studio/bad-request',power.className+' · '+issue)
  if(!power.durationTick||power.durationTick==='none')return ''
  const side=power.durationTick==='owner'?'Owner.Side':'global::MegaCrit.Sts2.Core.Combat.CombatSide.Enemy'
  return `    public override async global::System.Threading.Tasks.Task AfterSideTurnEnd(
        global::MegaCrit.Sts2.Core.GameActions.Multiplayer.PlayerChoiceContext choiceContext,
        global::MegaCrit.Sts2.Core.Combat.CombatSide side,
        global::System.Collections.Generic.IEnumerable<global::MegaCrit.Sts2.Core.Entities.Creatures.Creature> participants)
    {
        if (side == ${side})
        {
            await global::MegaCrit.Sts2.Core.Commands.PowerCmd.TickDownDuration(this);
        }
    }
`
}

export function transformPowerDuration(source){
  const start=source.indexOf('function powerCode(power, project) {')
  const end=source.indexOf('function keywordCode(',start)
  if(start<0||end<0)throw Error('Unsupported power generator anchor')
  const body=source.slice(start,end)
  const closing='\n\n}\n`'
  if(body.split(closing).length!==3)throw Error('Unsupported BaseLib/RitsuLib power templates')
  const templates=body.replaceAll(closing,'\n\n${powerDurationHook(power,project.library)}}\n`')
  return source.slice(0,start)+powerDurationIssue+'\n'+powerDurationHook+'\n'+templates+source.slice(end)
}
