import {checkedResource} from './shell/resource-model.mjs'

import {hudMembers} from './resource-hud.mjs'

// Preserve the exact t10 source when no HUD has been requested.
export function resourceCode(raw,library){
 if(!['base','ritsu'].includes(library))throw Error('资源遗物仅支持 BaseLib 和 RitsuLib。')
 const spec=checkedResource(raw)
 const {name,namespace,slots,initial,switches,regenTarget,regen}=spec
 const members=hudMembers(spec)
 const base=library==='base'
 const register=base?'BaseLib.Utils.Pool':'STS2RitsuLib.Interop.AutoRegistration.RegisterRelic'
 const model=base?'BaseLib.Abstracts.CustomRelicModel':'STS2RitsuLib.Scaffolding.Content.ModRelicTemplate'
 const core='global::MegaCrit.Sts2.Core'
 const task='global::System.Threading.Tasks.Task'
 const target=regenTarget==='active'?'_active':regenTarget
 return `namespace ${namespace};

[global::${register}(typeof(${core}.Models.RelicPools.SharedRelicPool))]
public sealed class ${name} : global::${model}
{
    public override ${core}.Entities.Relics.RelicRarity Rarity => ${core}.Entities.Relics.RelicRarity.Common;

    private ${core}.Combat.CombatId? _combat;
    private int[] _amounts = global::System.Array.Empty<int>();
    private int _remaining;
    private int _active = ${initial};

    protected override void DeepCloneFields()
    {
        base.DeepCloneFields();${members?'\n        _resourceHud = null;':''}
        _amounts = (int[])_amounts.Clone();
    }

    private bool IsLive => _combat.HasValue && IsMutable && !HasBeenRemovedFromState &&
        ${core}.Combat.CombatManager.Instance.IsCurrentLiveCombat(_combat);
    public override bool ShowCounter => IsLive;
    public override int DisplayAmount => Read(-1);
    public int ActiveSlot => IsLive ? _active : -1;
    public int SwitchesLeft => IsLive ? _remaining : 0;

    private static int Capacity(int slot) => slot switch
    {
${slots.map((s,i)=>'        '+i+' => '+s.cap+',').join('\n')}
        _ => 0
    };

    // -1 selects the active slot. Every explicit slot is zero-based.
    private int ResolveSlot(int slot)
    {
        if (!IsLive) return -1;
        if (slot == -1) return _active;
        return slot >= 0 && slot < _amounts.Length ? slot : -1;
    }

    public int Read(int slot)
    {
        int index = ResolveSlot(slot);
        return index < 0 ? 0 : _amounts[index];
    }

    public bool CanSpend(int slot, int amount) => amount > 0 && Read(slot) >= amount;

    public bool TrySpend(int slot, int amount)
    {
        int index = ResolveSlot(slot);
        if (index < 0 || amount <= 0 || _amounts[index] < amount) return false;
        _amounts[index] -= amount;
        InvokeDisplayAmountChanged();
        return true;
    }

    public void Gain(int slot, int amount)
    {
        int index = ResolveSlot(slot);
        if (index < 0 || amount <= 0) return;
        int gain = global::System.Math.Min(amount, Capacity(index) - _amounts[index]);
        if (gain <= 0) return;
        _amounts[index] += gain;
        InvokeDisplayAmountChanged();
    }

    public bool CanSwitch(int slot) =>
        IsLive && _remaining > 0 && slot >= 0 && slot < _amounts.Length && slot != _active;

    public bool TrySwitch(int slot)
    {
        if (!CanSwitch(slot)) return false;
        _active = slot;
        _remaining--;
        InvokeDisplayAmountChanged();
        return true;
    }

    public override ${task} BeforeCombatStart()
    {
        AssertMutable();
${members?'        ReleaseResourceHud();\n':''}        _combat = ${core}.Combat.CombatManager.Instance.CurrentCombatId;
        _amounts = new int[] { ${slots.map(s=>s.start).join(', ')} };
        _active = ${initial};
        _remaining = 0;
        InvokeDisplayAmountChanged();${members?'\n        MountResourceHud();':''}
        return ${task}.CompletedTask;
    }

    public override ${task} AfterPlayerTurnStartEarly(
        ${core}.GameActions.Multiplayer.PlayerChoiceContext choiceContext,
        ${core}.Entities.Players.Player player)
    {
        if (!IsLive || player != Owner) return ${task}.CompletedTask;
${members?'        MountResourceHud();\n':''}        _remaining = ${switches};
        int index = ${target};
        _amounts[index] = global::System.Math.Min(Capacity(index), _amounts[index] + ${regen});
        InvokeDisplayAmountChanged();
        return ${task}.CompletedTask;
    }

    public override ${task} AfterCombatEnd(${core}.Rooms.CombatRoom room)
    {
        AssertMutable();
${members?'        ReleaseResourceHud();\n':''}        _combat = null;
        _amounts = global::System.Array.Empty<int>();
        _active = ${initial};
        _remaining = 0;
        InvokeDisplayAmountChanged();
        return ${task}.CompletedTask;
    }
${members}}
`
}
