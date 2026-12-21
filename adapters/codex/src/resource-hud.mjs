import {checkedResource} from './shell/resource-model.mjs'

// Emit UTF-16 escapes even for quotes, bidi controls and line separators.
// Labels are plain text, never interpreted as Godot markup or C# expressions.
const literal=text=>'"'+text.split('').map(c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')).join('')+'"'

export function hudBuilder(raw){
 const {slots,title,hud}=checkedResource(raw)
 if(!hud||hud.mode==='off')return ''
 const godot='global::Godot.'
 return `    public static G.Control BuildResourceHud(
        G.Control host, global::System.Func<int, int> read,
        global::System.Func<int> active, global::System.Func<int> left,
        global::System.Func<bool> live, global::System.Func<bool> allow,
        global::System.Action<int> change)
    {
        const float width = ${hud.width}f, height = ${48+42*slots.length}f;
        var names = new string[] { ${slots.map(s=>literal(s.label)).join(', ')} };
        var caps = new int[] { ${slots.map(s=>s.cap).join(', ')} };
        var colors = new G.Color[] { ${slots.map(s=>'new G.Color("'+s.color+'")').join(', ')} };
        var panel = new G.Panel
        {
            Name = "StudioResource_${raw.name}",
            MouseFilter = G.Control.MouseFilterEnum.Ignore,
            Size = new G.Vector2(width, height)
        };
        var style = new G.StyleBoxFlat { BgColor = new G.Color("#111826ed"),
            BorderColor = new G.Color("#52617a") };
        style.SetBorderWidthAll(1);
        style.SetCornerRadiusAll(10);
        panel.AddThemeStyleboxOverride("panel", style);

        G.Label Caption(G.Control parent, string id, float x, float y, float w, int font, bool right)
        {
            var label = new G.Label { Name = id, Position = new G.Vector2(x, y),
                Size = new G.Vector2(w, 24f), ClipText = true,
                HorizontalAlignment = right ? G.HorizontalAlignment.Right : G.HorizontalAlignment.Left,
                VerticalAlignment = G.VerticalAlignment.Center, MouseFilter = G.Control.MouseFilterEnum.Ignore };
            label.AddThemeFontSizeOverride("font_size", font);
            label.AddThemeColorOverride("font_color", new G.Color("#edf3ff"));
            parent.AddChild(label);
            return label;
        }
        var heading = Caption(panel, "Title", 12, 8, width - 98, 16, false);
        heading.Text = ${literal(title)};
        var remaining = Caption(panel, "Remaining", width - 86, 8, 74, 14, true);
        var buttons = new G.Button[names.Length];
        var fills = new G.ColorRect[names.Length];
        var amounts = new G.Label[names.Length];
        var titles = new G.Label[names.Length];

        void Refresh()
        {
            if (!G.GodotObject.IsInstanceValid(panel) || panel.IsQueuedForDeletion()) return;
            if (!live())
            {
                panel.Hide();
                panel.QueueFree();
                return;
            }
            var area = host.Size;
            float scale = global::System.Math.Clamp(global::System.Math.Min((area.X - 16f) / width,
                (area.Y - 16f) / height), 0.01f, ${hud.scale}f / 100f);
            float w = width * scale, h = height * scale;
            panel.Scale = new G.Vector2(scale, scale);
            panel.Position = new G.Vector2(
                global::System.Math.Clamp(${hud.anchor==='right'?'area.X - w - ':''}${hud.x}f, 8f, global::System.Math.Max(8f, area.X - w - 8f)),
                global::System.Math.Clamp((area.Y - h) / 2f + (${hud.y}f), 8f, global::System.Math.Max(8f, area.Y - h - 8f)));
            int current = active(), budget = left();
            bool interactive = ${hud.mode==='switch'?'budget > 0 && allow()':'false'};
            remaining.Text = "\\u5207\\u6362 " + budget;
            for (int i = 0; i < names.Length; i++)
            {
                int value = global::System.Math.Clamp(read(i), 0, caps[i]);
                bool selected = current == i;
                var button = buttons[i];
                button.Disabled = !interactive || selected;
                button.MouseFilter = button.Disabled ? G.Control.MouseFilterEnum.Ignore : G.Control.MouseFilterEnum.Stop;
                titles[i].Text = (selected ? "\\u25c6 " : "") + names[i];
                titles[i].Modulate = colors[i];
                amounts[i].Text = value + " / " + caps[i];
                fills[i].Size = new G.Vector2((width - 36f) * value / caps[i], 5f);
            }
        }
        for (int i = 0; i < names.Length; i++)
        {
            int index = i;
            var button = new G.Button { Name = "Slot" + i, Flat = true, FocusMode = G.Control.FocusModeEnum.None,
                Position = new G.Vector2(8f, 37f + i * 42f), Size = new G.Vector2(width - 16f, 40f),
                MouseFilter = G.Control.MouseFilterEnum.Ignore, Disabled = true };
            buttons[i] = button;
            panel.AddChild(button);
            titles[i] = Caption(button, "Label", 10, 1, width - 120, 15, false);
            amounts[i] = Caption(button, "Amount", width - 118, 1, 92, 14, true);
            var track = new G.ColorRect { Name = "Track", Color = new G.Color("#344055"),
                Position = new G.Vector2(10, 29), Size = new G.Vector2(width - 36f, 5f),
                MouseFilter = G.Control.MouseFilterEnum.Ignore };
            button.AddChild(track);
            fills[i] = new G.ColorRect { Name = "Fill", Color = colors[i], Position = track.Position,
                MouseFilter = G.Control.MouseFilterEnum.Ignore };
            button.AddChild(fills[i]);${hud.mode==='switch'?`
            button.Pressed += () =>
            {
                if (!G.GodotObject.IsInstanceValid(panel) || panel.IsQueuedForDeletion() ||
                    !panel.IsVisibleInTree() || button.Disabled || !live() || !allow() ||
                    left() <= 0 || active() == index) return;
                change(index);
                Refresh();
            };`:''}
        }
        var timer = new G.Timer { Name = "Refresh", WaitTime = 0.1, Autostart = true };
        timer.Timeout += Refresh;
        panel.AddChild(timer);
        host.AddChild(panel);
        Refresh();
        return panel;
    }`.replaceAll(/\bG\./g,godot)
}


function switchingCode({name}){
 const core='global::MegaCrit.Sts2.Core'
 const action=core+'.GameActions'
 const net=core+'.Multiplayer.Game.NetGameType'
 const player=core+'.Entities.Players.Player'
 const kind=core+'.Entities.Multiplayer.GameActionType'
 const task='global::System.Threading.Tasks.Task'
 return `
    private bool CanUseResourceHud()
    {
        var run = ${core}.Runs.RunManager.Instance;
        var combat = ${core}.Combat.CombatManager.Instance;
        var room = ${core}.Nodes.Rooms.NCombatRoom.Instance;
        var hand = room?.Ui?.Hand;
        return IsLive && _remaining > 0 && run.NetService?.Type == ${net}.Singleplayer &&
            !run.IsPaused && !run.IsCleaningUp && !combat.IsPaused && !combat.IsOverOrEnding &&
            !combat.PlayerActionsDisabled && !combat.EndingPlayerTurnPhaseOne && !combat.EndingPlayerTurnPhaseTwo &&
            ${core}.Context.LocalContext.IsMe(Owner) && !Owner.Creature.IsDead &&
            combat.IsPartOfPlayerTurn(Owner) && !combat.IsPlayerReadyToEndTurn(Owner) &&
            run.ActionQueueSynchronizer?.CombatState == ${core}.Entities.Multiplayer.ActionSynchronizerCombatState.PlayPhase &&
            run.ActionQueueSet is { IsEmpty: true } && run.ActionExecutor is { IsRunning: false, IsPaused: false } &&
            room != null && room.Mode == ${core}.Rooms.CombatRoomMode.ActiveCombat &&
            ${core}.Nodes.Screens.ScreenContext.ActiveScreenContext.Instance.IsCurrent(room) &&
            hand != null && hand.IsVisibleInTree() && hand.CurrentMode == ${core}.Nodes.Combat.NPlayerHand.Mode.Play &&
            !hand.InCardPlay && !hand.PeekButton.IsPeeking && !${core}.Nodes.Combat.NTargetManager.Instance.IsInSelection;
    }

    private void SwitchFromHud(int slot)
    {
        if (!CanUseResourceHud() || !CanSwitch(slot) || Owner.PlayerCombatState is not { } state) return;
        ${core}.Runs.RunManager.Instance.ActionQueueSynchronizer.RequestEnqueue(
            new ${name}SwitchAction(Owner, slot, state.TurnNumber, this));
    }

    // The button can request a change, but only the combat queue can commit it.
    private sealed class ${name}SwitchAction : ${action}.GameAction
    {
        private readonly ${player} _player;
        private readonly int _slot, _turn;
        private readonly ${name}? _source;
        private readonly ${core}.Combat.CombatId? _combatId;

        public ${name}SwitchAction(${player} player, int slot, int turn, ${name}? source)
        {
            _player = player;
            _slot = slot;
            _turn = turn;
            _source = source;
            _combatId = ${core}.Combat.CombatManager.Instance.CurrentCombatId;
        }

        public override ulong OwnerId => _player.NetId;
        public override ${kind} ActionType => ${kind}.CombatPlayPhaseOnly;
        public override ${action}.Multiplayer.INetAction ToNetAction() =>
            new ${name}SwitchNetAction { Slot = _slot, Turn = _turn };

        protected override ${task} ExecuteAction()
        {
            var combat = ${core}.Combat.CombatManager.Instance;
            var mode = ${core}.Runs.RunManager.Instance.NetService?.Type;
            var relic = _player.GetRelic<${name}>();
            if ((mode != ${net}.Singleplayer && mode != ${net}.Replay) ||
                (_source != null && (!global::System.Object.ReferenceEquals(_source, relic) || !combat.IsCurrentLiveCombat(_combatId))) ||
                relic == null || !relic.IsLive || combat.IsOverOrEnding || _player.Creature.IsDead ||
                _player.PlayerCombatState?.TurnNumber != _turn || !combat.IsPartOfPlayerTurn(_player) ||
                combat.IsPlayerReadyToEndTurn(_player) || !relic.TrySwitch(_slot)) return ${task}.CompletedTask;
            if (mode == ${net}.Singleplayer &&
                ${core}.Nodes.Rooms.NCombatRoom.Instance?.Ui?.Hand is { } hand)
                foreach (var holder in hand.ActiveHolders) holder.UpdateCard();
            return ${task}.CompletedTask;
        }
    }

    public struct ${name}SwitchNetAction : ${action}.Multiplayer.INetAction
    {
        public int Slot;
        public int Turn;
        public ${action}.GameAction ToGameAction(${player} player) => new ${name}SwitchAction(player, Slot, Turn, null);
        public void Serialize(${core}.Multiplayer.Serialization.PacketWriter writer)
        {
            writer.WriteInt(Slot);
            writer.WriteInt(Turn);
        }
        public void Deserialize(${core}.Multiplayer.Serialization.PacketReader reader)
        {
            Slot = reader.ReadInt();
            Turn = reader.ReadInt();
        }
    }
`
}

export function hudMembers(spec){
 const code=hudBuilder(spec)
 if(!code)return ''
 const clickable=spec.hud.mode==='switch'
 return `
    private global::Godot.Control? _resourceHud;

    private void ReleaseResourceHud()
    {
        var panel = _resourceHud;
        _resourceHud = null;
        if (panel == null || !global::Godot.GodotObject.IsInstanceValid(panel) || panel.IsQueuedForDeletion()) return;
        panel.Hide();
        panel.QueueFree();
    }

    private void MountResourceHud()
    {
        if (!IsLive || !global::MegaCrit.Sts2.Core.Context.LocalContext.IsMe(Owner)) return;
        var host = global::MegaCrit.Sts2.Core.Nodes.Rooms.NCombatRoom.Instance?.Ui;
        if (host == null || !global::Godot.GodotObject.IsInstanceValid(host) || !host.IsInsideTree()) return;
        if (_resourceHud != null && global::Godot.GodotObject.IsInstanceValid(_resourceHud) &&
            !_resourceHud.IsQueuedForDeletion() && _resourceHud.GetParent() == host) return;
        ReleaseResourceHud();
        _resourceHud = BuildResourceHud(host, Read, () => ActiveSlot, () => SwitchesLeft,
            () => IsLive && global::MegaCrit.Sts2.Core.Nodes.Rooms.NCombatRoom.Instance?.Ui == host,
            ${clickable?'CanUseResourceHud, SwitchFromHud':'() => false, _ => { }'});
    }
${clickable?switchingCode(spec):''}
${code}
`
}
