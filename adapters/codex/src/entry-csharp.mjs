// Only our fixed helper is compiled. Project data reaches ParseText via stdin,
// never the compiler command, a build system, a resolver or a file in the SDK.
import {execFile} from 'node:child_process'
import {mkdtemp, writeFile, copyFile, realpath, readdir} from 'node:fs/promises'
import {unlinkSync, rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'

const dotnet='C:/Program Files/dotnet'
const codeAnalysis=['Microsoft.CodeAnalysis.dll','Microsoft.CodeAnalysis.CSharp.dll']
async function latest10(folder){
  const base=path.join(dotnet,folder)
  const versions=(await readdir(base,{withFileTypes:true}))
    .filter(d=>d.isDirectory()&&/^10\.0\.\d+$/.test(d.name)).map(d=>d.name)
    .sort((a,b)=>Number(b.slice(5))-Number(a.slice(5)))
  if(!versions.length)throw Error('未找到 .NET 10')
  const absolute=path.join(base,versions[0])
  if((await realpath(absolute)).toLowerCase()!==absolute.toLowerCase())throw Error('不支持重定向 SDK')
  return absolute
}
function execute(args,cwd,input='',maxBuffer=2**20){
  return new Promise((resolve,reject)=>{
    const child=execFile(path.join(dotnet,'dotnet.exe'),args,{
      cwd,timeout:15000,windowsHide:true,encoding:'utf8',maxBuffer,
      env:{SystemRoot:process.env.SystemRoot,TEMP:cwd,TMP:cwd,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_EnableDiagnostics:'0'}
    },(error,stdout,stderr)=>error?reject(new Error(stdout+stderr)):resolve(stdout))
    child.stdin.on('error',reject)
    child.stdin.end(input)
  })
}
let tool
async function compile(){
  const sdk=path.join(await latest10('sdk'),'Roslyn','bincore')
  const runtime=await latest10('shared/Microsoft.NETCore.App')
  const refs=['Private.CoreLib','Runtime','Linq','Console','Collections','Collections.Immutable','Text.Json','IO.FileSystem','Runtime.Extensions','Memory'].map(x=>path.join(runtime,'System.'+x+'.dll'))
  const cwd=await mkdtemp(path.join(await realpath(tmpdir()),'studio-roslyn-'))
  const unit='Fields.cs',dll='Fields.dll'
  const dispose=()=>{
    for(const leaf of [unit,dll,...codeAnalysis]){
      try{unlinkSync(path.join(cwd,leaf))}catch{}
    }
    try{rmdirSync(cwd)}catch{}
  }
  try{
    await writeFile(path.join(cwd,unit),parser,{flag:'wx'})
    await execute([path.join(sdk,'csc.dll'),'-noconfig','-nologo','-nostdlib','-target:exe','-out:'+dll,'-utf8output',
      ...[...refs,...codeAnalysis.map(x=>path.join(sdk,x))].map(x=>'-reference:'+x),unit],cwd)
    for(const leaf of codeAnalysis)await copyFile(path.join(sdk,leaf),path.join(cwd,leaf))
    process.once('exit',dispose)
    return {cwd,dll,sdk}
  }catch(error){dispose();throw error}
}
export async function parseClass(text,ref,bases=[]){
  try{
    const {cwd,dll,sdk}=await (tool??=compile())
    const output=await execute(['exec','--runtimeconfig',path.join(sdk,'csc.runtimeconfig.json'),path.join(cwd,dll)],cwd,
      JSON.stringify({source:text,kind:ref.kind,name:ref.className,ns:ref.namespace??null,key:ref.varKey??ref.key??null,bases}),
      ['structureBatch','relocate'].includes(ref.kind)?16*2**20:undefined)
    return JSON.parse(output)
  }catch{
    return {error:'无法使用可信 .NET 10 Roslyn 解析器，原文件只读。'}
  }
}

const parser=String.raw`
using System;
using System.Linq;
using System.Collections.Generic;
using System.Text;
using System.Text.Json;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using K=Microsoft.CodeAnalysis.CSharp.SyntaxKind;

record Input(string source,string kind,string name,string ns,string key,string[] bases);
class Program {
  static void Main() {
    Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);
    var input=JsonSerializer.Deserialize<Input>(Console.In.ReadToEnd());
    Console.Write(JsonSerializer.Serialize(Inspect(input)));
  }
  static string Ns(SyntaxNode n)=>string.Join(".",n.Ancestors().OfType<BaseNamespaceDeclarationSyntax>().Reverse().Select(s=>s.Name.ToString()));
  static bool CardRoot(string name)=>name is "CustomCardModel" or "CardModel" or "ModCardTemplate";
  static bool Positional(ArgumentSyntax a)=>a.NameColon==null && a.RefKindKeyword.RawKind==0;
  // A scanner match is only a hint. Require the supplied ancestors, in order,
  // to forward each argument unchanged and have no behavior of their own.
  static string CardModel(Input input,ClassDeclarationSyntax leaf,string model,BaseTypeDeclarationSyntax[] types){
    if(types.Any(t=>t.Identifier.ValueText==model))return "";
    if(input.bases.Length==0)return CardRoot(model)?model:"";
    var constructors=leaf.Members.OfType<ConstructorDeclarationSyntax>().Where(x=>!x.Modifiers.Any(K.StaticKeyword)).ToArray();
    if(constructors.Length!=1 || constructors[0].ParameterList.Parameters.Count!=0 ||
       constructors[0].Initializer is not ConstructorInitializerSyntax init || !init.IsKind(K.BaseConstructorInitializer) ||
       !init.ArgumentList.Arguments.All(Positional))return "";
    int count=init.ArgumentList.Arguments.Count;
    var seen=new HashSet<string>{input.name};
    string[] signature={"int","CardType","CardRarity","TargetType","bool","bool"};
    foreach(var source in input.bases){
      if(CardRoot(model)||!seen.Add(model)||count<4||count>6)return "";
      var root=CSharpSyntaxTree.ParseText(source).GetRoot();
      if(root.ContainsDiagnostics||root.ContainsDirectives||root.DescendantNodes().OfType<UsingDirectiveSyntax>().Any(u=>u.Alias!=null))return "";
      var declarations=root.DescendantNodes().OfType<BaseTypeDeclarationSyntax>().ToArray();
      if(declarations.Length!=1 || declarations[0] is not ClassDeclarationSyntax parent ||
         parent.Identifier.ValueText!=model || Ns(parent)!=Ns(leaf) || parent.TypeParameterList!=null || parent.ParameterList!=null ||
         parent.Modifiers.Any(K.PartialKeyword) || parent.Modifiers.Any(K.SealedKeyword) ||
         parent.BaseList?.Types.FirstOrDefault()?.Type is not IdentifierNameSyntax next)return "";
      var ctors=parent.Members.OfType<ConstructorDeclarationSyntax>().ToArray();
      if(ctors.Length!=1 || ctors[0] is not ConstructorDeclarationSyntax ctor || ctor.Identifier.ValueText!=model ||
         !ctor.Modifiers.Any(m=>m.IsKind(K.ProtectedKeyword)||m.IsKind(K.PublicKeyword)) ||
         ctor.Body?.Statements.Count!=0 || ctor.Initializer is not ConstructorInitializerSyntax forward ||
         !forward.IsKind(K.BaseConstructorInitializer))return "";
      foreach(var member in parent.Members){
        if(member==ctor)continue;
        if(member is not PropertyDeclarationSyntax p || p.Identifier.ValueText!="PortraitPath" ||
           !p.Modifiers.Any(K.OverrideKeyword) || p.Type.ToString()!="string" || p.ExpressionBody==null)return "";
      }
      var pars=ctor.ParameterList.Parameters;
      var args=forward.ArgumentList.Arguments;
      if(pars.Count<count || pars.Count>6 || args.Count!=pars.Count || pars.Select(p=>p.Identifier.ValueText).Distinct().Count()!=pars.Count)return "";
      for(int i=0;i<pars.Count;i++){
        var p=pars[i];
        if(p.Modifiers.Count!=0 || p.Type?.ToString()!=signature[i] ||
           i>=count&&p.Default==null || p.Default!=null&&(i<4 || p.Default.Value.Kind() is not (K.TrueLiteralExpression or K.FalseLiteralExpression)) ||
           !Positional(args[i]) || args[i].Expression is not IdentifierNameSyntax id || id.Identifier.ValueText!=p.Identifier.ValueText)return "";
      }
      count=args.Count;
      model=next.Identifier.ValueText;
      if(types.Any(t=>t.Identifier.ValueText==model))return "";
    }
    return CardRoot(model)?model:"";
  }
  // Manual source editing is distinct from numeric inference. The renderer
  // can replace the expression or executable block, never the declaration.
  static object Logic(ClassDeclarationSyntax owner,string kind){
    var parts=new List<object>();
    void Part(string name,SyntaxNode expr,string part){
      if(expr==null)return;
      parts.Add(new {key="member:"+parts.Count,label=name,part,
        start=expr.Span.Start,end=expr.Span.End,line=expr.GetLocation().GetLineSpan().StartLinePosition.Line+1});
    }
    foreach(var node in owner.Members){
      if(node is MethodDeclarationSyntax m){
        string name=(m.ExplicitInterfaceSpecifier?.ToString()??"")+m.Identifier.ValueText+(m.TypeParameterList?.ToString()??"")+m.ParameterList.ToString();
        Part(name,m.Body,"block");
        Part(name,m.ExpressionBody?.Expression,"expression");
      }else if(node is ConstructorDeclarationSyntax ctor){
        string name=ctor.Identifier.ValueText+ctor.ParameterList.ToString();
        if(ctor.Modifiers.Any(K.StaticKeyword))name="static "+name;
        if(ctor.Initializer!=null&&kind!="variables")Part(name+" : "+ctor.Initializer.ThisOrBaseKeyword.Text,ctor.Initializer.ArgumentList,"arguments");
        Part(name,ctor.Body,"block");
        Part(name,ctor.ExpressionBody?.Expression,"expression");
      }else if(node is PropertyDeclarationSyntax p && p.Identifier.ValueText!="Key"){
        string name=(p.ExplicitInterfaceSpecifier?.ToString()??"")+p.Identifier.ValueText;
        Part(name,p.ExpressionBody?.Expression,"expression");
        if(p.AccessorList!=null)foreach(var accessor in p.AccessorList.Accessors){
          Part(name+"."+accessor.Keyword.Text,accessor.Body,"block");
          Part(name+"."+accessor.Keyword.Text,accessor.ExpressionBody?.Expression,"expression");
        }
        Part(name,p.Initializer?.Value,"expression");
      }else if(node is FieldDeclarationSyntax f && f.Declaration.Type.ToString()!="string"){
        foreach(var variable in f.Declaration.Variables)
          if(variable.Identifier.ValueText!="Key")Part(variable.Identifier.ValueText,variable.Initializer?.Value,"expression");
      }
    }
    return new {parts};
  }
  // Batch paired syntax snapshots in one process. No compilation of the
  // supplied text, symbol resolution, call-graph or gameplay inference.
  static string Behavior(string before,string after,HashSet<string> names,out string[] hooks){
    hooks=Array.Empty<string>();
    ClassDeclarationSyntax Owner(string text){
      var root=CSharpSyntaxTree.ParseText(text).GetRoot();
      if(root.ContainsDiagnostics || root.DescendantTrivia().Any(t=>t.IsDirective && t.GetStructure() is not NullableDirectiveTriviaSyntax))return null;
      var types=root.DescendantNodes().OfType<BaseTypeDeclarationSyntax>().ToArray();
      return types.Length==1 ? types[0] as ClassDeclarationSyntax : null;
    }
    var next=Owner(after);
    var old=Owner(before);
    if(next==null || old==null || old.Identifier.ValueText!=next.Identifier.ValueText || Ns(next)!=Ns(old))return "unknown";
    bool Prose(string name)=>name.Contains("Description")||name.Contains("HoverTip")||name is "ToString" or "GetText" or "GetTitle";
    // A private method (including default accessibility) may be an unused helper.
    bool Visible(MethodDeclarationSyntax m)=>!m.Modifiers.Any(K.PrivateKeyword) &&
      m.Modifiers.Any(t=>t.Kind() is K.PublicKeyword or K.ProtectedKeyword or K.InternalKeyword);
    bool Hook(MethodDeclarationSyntax m)=>Visible(m)&&names.Contains(m.Identifier.ValueText);
    MethodDeclarationSyntax[] Methods(ClassDeclarationSyntax c){
      var methods=c.Members.OfType<MethodDeclarationSyntax>().Where(m=>!Prose(m.Identifier.ValueText)).ToArray();
      var main=methods.Where(Hook).ToArray();
      return main.Length>0?main:methods.Where(m=>m.Identifier.ValueText!="OnUpgrade").ToArray();
    }
    var methods=Methods(next);
    if(methods.Length==0)return next.Members.Any(n=>n is PropertyDeclarationSyntax p&&Prose(p.Identifier.ValueText) ||
      n is MethodDeclarationSyntax m&&Prose(m.Identifier.ValueText))?"description":"missing";
    string Tokens(SyntaxNode n)=>string.Join(" ",n.DescendantTokens().Select(t=>t.Kind() is
      K.StringLiteralToken or K.InterpolatedStringTextToken or K.MultiLineRawStringLiteralToken or K.SingleLineRawStringLiteralToken ? "<text>" : t.Text));
    bool Empty(ExpressionSyntax e){
      if(e is AwaitExpressionSyntax a)e=a.Expression;
      return e==null || e is ThrowExpressionSyntax t && Empty(t.Expression) ||
        e is ObjectCreationExpressionSyntax o && o.Type.ToString() is "NotImplementedException" or "System.NotImplementedException" ||
        e is MemberAccessExpressionSyntax m && m.Name.Identifier.ValueText=="CompletedTask" &&
          m.Expression.ToString() is "Task" or "ValueTask" or "System.Threading.Tasks.Task" or "System.Threading.Tasks.ValueTask";
    }
    bool Stub(StatementSyntax s)=>s switch {
      EmptyStatementSyntax=>true,ReturnStatementSyntax r=>Empty(r.Expression),
      ThrowStatementSyntax t=>Empty(t.Expression),ExpressionStatementSyntax e=>Empty(e.Expression),_=>false
    };
    // Check every named hook before aggregating the changed methods. Another
    // timing's implementation never fills an empty hook in the same class.
    hooks=methods.Where(Hook).Where(m=>m.Body!=null?m.Body.Statements.All(Stub):
      m.ExpressionBody!=null && Empty(m.ExpressionBody.Expression))
      .Select(m=>m.Identifier.ValueText).Distinct().ToArray();
    if(hooks.Length>0)return "stub";
    bool Executable(ExpressionSyntax e)=>e switch {
      AwaitExpressionSyntax a=>Executable(a.Expression),
      InvocationExpressionSyntax i=>!Prose(i.Expression.ToString()) && i.Expression.ToString()!="nameof" &&
        i.Expression is not MemberAccessExpressionSyntax {Expression:BaseExpressionSyntax},
      AssignmentExpressionSyntax a=>!Prose(a.Left.ToString()),
      BinaryExpressionSyntax or ConditionalExpressionSyntax=>true,
      PostfixUnaryExpressionSyntax or PrefixUnaryExpressionSyntax=>true,
      _=>false
    };
    // Compare actual expression tokens. A new local function, an extra
    // CompletedTask or a string edit around an old action is not a new action.
    IEnumerable<string> Actions(MethodDeclarationSyntax m){
      if(m.ExpressionBody?.Expression is ExpressionSyntax arrow && Executable(arrow))yield return Tokens(arrow);
      if(m.Body==null)yield break;
      foreach(var statement in m.Body.Statements){
        var action=statement switch {
          ExpressionStatementSyntax e=>e.Expression,ReturnStatementSyntax r=>r.Expression,_=>null
        };
        if(Executable(action))yield return Tokens(action);
        if(statement is ReturnStatementSyntax or ThrowStatementSyntax)yield break;
      }
    }
    var prior=Methods(old).ToLookup(p=>p.Identifier.ValueText);
    var results=new HashSet<string>();
    foreach(var group in methods.GroupBy(m=>m.Identifier.ValueText)){
      if(group.Count()!=1||prior[group.Key].Count()>1)return "unknown";
      var m=group.First();
      if(m.Body==null&&m.ExpressionBody==null)return "unknown";
      var actions=Actions(m).ToArray();
      if(actions.Length==0 || !Visible(m))
        results.Add("unknown");
      else if(prior[group.Key].FirstOrDefault() is MethodDeclarationSyntax original && actions.SequenceEqual(Actions(original)))
        results.Add("same");
      else results.Add("changed");
    }
    return results.Count==1?results.First():"unknown";
  }
  static IEnumerable<object> Outline(BaseTypeDeclarationSyntax type){
    foreach(var m in type.ChildNodes().OfType<MemberDeclarationSyntax>()){
      var span=m.GetLocation().GetLineSpan();
      object Item(string name,string kind,string signature=null)=>new {
        name,kind,signature=signature??name,line=span.StartLinePosition.Line+1,endLine=span.EndLinePosition.Line+1
      };
      switch(m){
        case MethodDeclarationSyntax x:
          yield return Item(x.Identifier.ValueText,"方法",x.ExplicitInterfaceSpecifier?.ToString()+x.Identifier.Text+x.TypeParameterList+x.ParameterList);break;
        case ConstructorDeclarationSyntax x: yield return Item(x.Identifier.ValueText,"构造",x.Identifier.Text+x.ParameterList);break;
        case DestructorDeclarationSyntax x: yield return Item("~"+x.Identifier.Text,"析构");break;
        case PropertyDeclarationSyntax x: yield return Item(x.Identifier.ValueText,"属性");break;
        case IndexerDeclarationSyntax x: yield return Item("this","索引","this"+x.ParameterList);break;
        case EventDeclarationSyntax x: yield return Item(x.Identifier.ValueText,"事件");break;
        case EnumMemberDeclarationSyntax x: yield return Item(x.Identifier.ValueText,"枚举");break;
        case BaseFieldDeclarationSyntax x:
          foreach(var v in x.Declaration.Variables)yield return Item(v.Identifier.ValueText,x is EventFieldDeclarationSyntax?"事件":"字段");
          break;
        case OperatorDeclarationSyntax x: yield return Item("operator "+x.OperatorToken.Text,"运算符","operator "+x.OperatorToken.Text+x.ParameterList);break;
        case ConversionOperatorDeclarationSyntax x: yield return Item(x.Type.ToString(),"转换",x.Type.ToString()+x.ParameterList);break;
      }
    }
  }
  // No project targets, packages, analyzers or generated binaries are executed.
  static object Relocate(Input input) {
    var trees=input.bases.Select(s=>CSharpSyntaxTree.ParseText(s)).ToArray();
    var options=new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary);
    var refs=((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")).Split(System.IO.Path.PathSeparator)
      .Where(p=>!p.Contains("CodeAnalysis")&&!p.EndsWith("Fields.dll")).Select(p=>MetadataReference.CreateFromFile(p)).ToArray();
    // A path-only change has identical C# compilation inputs. Do not require
    // the project SDK to resolve Godot references for a byte-identical move.
    if(input.name==input.ns)return new {result=input.bases};
    var previous=CSharpCompilation.Create("Check",trees,refs,options);
    string[] Errors(CSharpCompilation c)=>c.GetDiagnostics().Where(d=>d.Severity==DiagnosticSeverity.Error)
      .Take(5).Select(d=>d.Id+" "+d.GetMessage()).ToArray();
    var errors=Errors(previous);
    if(input.kind=="objectOutput")return new {errors};
    if(errors.Length>0)return new {error="原始源码未通过隔离编译 · "+string.Join(" / ",errors)};
    var result=new List<string>();
    foreach(var tree in trees){
      var root=tree.GetRoot();
      var nodes=root.DescendantNodes();
      if(root.DescendantTrivia().Any(t=>t.IsDirective))return new {error="含编译指令，需按工程配置人工复核。"};

      var model=previous.GetSemanticModel(tree);
      var changes=new List<Microsoft.CodeAnalysis.Text.TextChange>();
      foreach(var node in nodes.OfType<BaseNamespaceDeclarationSyntax>()){
        if(Ns(node)+"."+node.Name.ToString()=="."+input.name){
          if(node.Members.Count==0 || node.Members.Any(m=>m is not BaseTypeDeclarationSyntax t || t.Identifier.ValueText!=input.key))
            return new {error="原命名空间包含其他类型，需先拆分或手动调整引用。"};
          changes.Add(new(node.Name.Span,input.ns));
        }else if(Ns(node).StartsWith(input.name+".")||node.Name.ToString().StartsWith(input.name+"."))
          return new {error="存在嵌套命名空间，需人工核对。"};
      }
      foreach(var n in nodes.Where(n=>n is NameSyntax || n is MemberAccessExpressionSyntax)){
        if(n.Parent is AliasQualifiedNameSyntax || n.Parent is QualifiedNameSyntax q && q.Right==n || n.Parent is MemberAccessExpressionSyntax m && m.Name==n)continue;
        if(n.Ancestors().Any(a=>a is BaseNamespaceDeclarationSyntax d && d.Name.Span.Contains(n.Span)))continue;
        if(model.GetSymbolInfo(n).Symbol is INamespaceSymbol symbol && symbol.ToDisplayString()==input.name){
          if(n.ToString()!=input.name && n.ToString()!="global::"+input.name)
            return new {error="发现相对命名空间或别名引用，请人工核对。"};
          changes.Add(new(n.Span,n.ToString().Replace(input.name,input.ns)));
        }
      }
      if(nodes.OfType<LiteralExpressionSyntax>().Any(n=>n.Token.ValueText.Contains(input.name+"."+input.key)))
        return new {error="字符串可能通过反射引用类型，请先人工核对。"};
      result.Add(tree.GetText().WithChanges(changes).ToString());
    }
    errors=Errors(CSharpCompilation.Create("Check",result.Select(s=>CSharpSyntaxTree.ParseText(s)),refs,options));
    if(errors.Length>0)return new {error="变更后未通过隔离编译 · "+string.Join(" / ",errors)};
    return new {result};
  }
  // STS2 v0.111.1. Accept simple names and exact qualifications only. This
  // inspects one file, without loading a project's assemblies or executing it.
  const string Core="MegaCrit.Sts2.Core.";
  static bool FlowType(string actual,string full)=>
    actual==full || actual=="global::"+full || actual==full[(full.LastIndexOf('.')+1)..];
  static bool FlowParticipants(TypeSyntax type){
    var generic=type switch {
      GenericNameSyntax simple=>simple,
      QualifiedNameSyntax {Right:GenericNameSyntax qualified}=>qualified,
      _=>null
    };
    return generic?.Arity==1 && FlowType(type.ToString().Split('<')[0],"System.Collections.Generic.IEnumerable") &&
      FlowType(generic.TypeArgumentList.Arguments[0].ToString(),Core+"Entities.Creatures.Creature");
  }
  static bool EnemyCard(ClassDeclarationSyntax owner,string model){
    // CardModel.TargetType is virtual. A declaration here can invalidate
    // even a literal AnyEnemy passed to the base constructor.
    if(owner.Members.Any(m=>m is PropertyDeclarationSyntax p && p.Identifier.ValueText=="TargetType" ||
       m is FieldDeclarationSyntax f && f.Declaration.Variables.Any(v=>v.Identifier.ValueText=="TargetType")))return false;
    var ctors=owner.Members.OfType<ConstructorDeclarationSyntax>().Where(x=>!x.Modifiers.Any(K.StaticKeyword)).ToArray();
    if(ctors.Length!=1 || ctors[0].Identifier.ValueText!=owner.Identifier.ValueText ||
       ctors[0].ParameterList.Parameters.Count!=0 || ctors[0].Initializer is not ConstructorInitializerSyntax init ||
       !init.IsKind(K.BaseConstructorInitializer))return false;
    var args=init.ArgumentList.Arguments;
    return args.Count>=4 && args.Count<=(model=="CardModel"?5:6) && args.All(Positional) &&
      args[3].Expression is MemberAccessExpressionSyntax target && target.IsKind(K.SimpleMemberAccessExpression) &&
      target.Name.ToString()=="AnyEnemy" && FlowType(target.Expression.ToString(),Core+"Entities.Cards.TargetType");
  }
  static object FlowTarget(Input input,CompilationUnitSyntax root){
    bool play=input.name=="OnPlay",end=input.name=="BeforeSideTurnEnd",power=input.key=="power";
    bool played=input.name=="AfterCardPlayed";
    if(!play && !played && !end && input.name!="AfterPlayerTurnStart" ||
       input.key!="normal" && input.key!=(play?"enemy":"power"))
      return new {error="不支持该时机或目标类型。"};
    var directives=root.DescendantTrivia().Where(t=>t.IsDirective).ToArray();
    if(root.AttributeLists.Any() || root.Members.OfType<GlobalStatementSyntax>().Any() ||
       directives.Any(t=>t.GetStructure() is not (NullableDirectiveTriviaSyntax or RegionDirectiveTriviaSyntax or EndRegionDirectiveTriviaSyntax)) ||
       root.DescendantNodes().Any(n=>n is ExternAliasDirectiveSyntax or DelegateDeclarationSyntax ||
         n is UsingDirectiveSyntax u && (u.Alias!=null || u.GlobalKeyword.RawKind!=0 || u.StaticKeyword.RawKind!=0)))
      return new {error="文件含别名、特殊指令或其他不支持的声明，无法确定目标。"};
    var types=root.DescendantNodes().OfType<BaseTypeDeclarationSyntax>().ToArray();
    if(types.Length!=1 || types[0] is not ClassDeclarationSyntax owner || owner.ParameterList!=null ||
       owner.TypeParameterList!=null || owner.Modifiers.Any(t=>t.Kind() is not (K.PublicKeyword or K.InternalKeyword or K.SealedKeyword)) ||
       input.ns!=null && Ns(owner)!=input.ns)
      return new {error="需要唯一、完整、无嵌套的具体类，请核对命名空间。"};
    string model=owner.BaseList?.Types.FirstOrDefault()?.Type.ToString()??"";
    if(FlowType(model,Core+"Models.CardModel"))model="CardModel";
    if(FlowType(model,Core+"Models.RelicModel"))model="RelicModel";
    if(FlowType(model,Core+"Models.PowerModel"))model="PowerModel";
    bool validModel=play ? CardRoot(model) : power ? model is "PowerModel" or "CustomPowerModel" or "ModPowerTemplate"
      : model is "RelicModel" or "CustomRelicModel" or "ModRelicTemplate";
    if(owner.Identifier.ValueText==model || !validModel)
      return new {error=power?"当前时机需要可确认的状态直接基类。":"当前时机需要可确认的卡牌或遗物直接基类。"};
    if(input.key=="enemy" && !EnemyCard(owner,model))
      return new {error="无法从唯一无参构造函数确认单体敌人目标 TargetType.AnyEnemy。"};
    var found=owner.Members.OfType<MethodDeclarationSyntax>().Where(m=>m.Identifier.ValueText==input.name).ToArray();
    if(owner.Identifier.ValueText==input.name || owner.Members.Any(m=>m switch {
      PropertyDeclarationSyntax x=>x.Identifier.ValueText==input.name,
      EventDeclarationSyntax x=>x.Identifier.ValueText==input.name,
      BaseFieldDeclarationSyntax x=>x.Declaration.Variables.Any(v=>v.Identifier.ValueText==input.name),
      _=>false
    }))return new {error="类内已有同名成员，不能写入 "+input.name+"。"};
    if(input.bases is ["insert"]){
      if(owner.OpenBraceToken.RawKind==0 || owner.CloseBraceToken.RawKind==0 ||
         owner.BaseList.Types.Count!=1 || owner.BaseList.Types[0] is not SimpleBaseTypeSyntax ||
         owner.Modifiers.GroupBy(t=>t.Kind()).Any(g=>g.Count()>1) ||
         owner.Modifiers.Any(K.PublicKeyword) && owner.Modifiers.Any(K.InternalKeyword))
        return new {error="新增方法需要有完整类体和明确直接基类的具体类。"};
      if(owner.Members.Any(m=>m switch {
        MethodDeclarationSyntax x=>x.Identifier.ValueText==input.name,
        PropertyDeclarationSyntax or EventDeclarationSyntax or BaseFieldDeclarationSyntax=>false,
        ConstructorDeclarationSyntax x=>x.Identifier.ValueText!=owner.Identifier.ValueText,
        DestructorDeclarationSyntax x=>x.Identifier.ValueText!=owner.Identifier.ValueText,
        IndexerDeclarationSyntax or OperatorDeclarationSyntax or ConversionOperatorDeclarationSyntax=>false,
        _=>true
      }))return new {error="类内已有同名成员或存在无法确认的声明，不能新增 "+input.name+"。"};
      // Leave trailing comments on the previous member and leading trivia on the closing brace.
      return new {insert=true,start=owner.CloseBraceToken.FullSpan.Start,ownerStart=owner.SpanStart,
        memberStart=owner.Members.LastOrDefault()?.SpanStart,
        className=owner.Identifier.ValueText,@namespace=Ns(owner),method=input.name};
    }
    if(found.Length!=1)return new {error="找不到唯一的 "+input.name+" 方法，请检查是否缺失或有重载。"};
    var method=found[0];
    var ps=method.ParameterList.Parameters;
    if(method.Identifier.Text!=method.Identifier.ValueText || method.ExplicitInterfaceSpecifier!=null || method.TypeParameterList!=null || method.Modifiers.Count!=3 ||
       !method.Modifiers.Any(play?K.ProtectedKeyword:K.PublicKeyword) || !method.Modifiers.Any(K.OverrideKeyword) ||
       !method.Modifiers.Any(K.AsyncKeyword) || !FlowType(method.ReturnType.ToString(),"System.Threading.Tasks.Task") ||
       ps.Count!=(end?3:2) || ps.Any(p=>p.Type==null || p.Modifiers.Any() || p.Default!=null) ||
       !FlowType(ps[0].Type.ToString(),Core+"GameActions.Multiplayer.PlayerChoiceContext") ||
       !FlowType(ps[1].Type.ToString(),Core+(play || played?"Entities.Cards.CardPlay":end?"Combat.CombatSide":"Entities.Players.Player")) ||
       end && !FlowParticipants(ps[2].Type))
      return new {error=input.name+" 必须符合游戏的 async override Task 方法签名。"};
    var parameters=ps.Select(p=>p.Identifier.Text).ToArray();
    if(parameters.Distinct().Count()!=ps.Count || ps.Any(p=>p.Identifier.Text!=p.Identifier.ValueText ||
       p.Identifier.ValueText is "self" or "counter" or "amount" or "i" or "target" or "prefs" or "cards" or "selected" or
         "Owner" or "Amount" or "currentPower" or "global" or "await" or "flowPlayer" or "flowStacks" or "flowTarget"))
      return new {error="参数名重复、包含转义或与生成代码冲突。"};
    SyntaxNode body=(SyntaxNode)method.Body??method.ExpressionBody;
    if(body==null)return new {error="方法没有可替换的方法体。"};
    int start=body.Span.Start,finish=method.Body==null?method.SemicolonToken.Span.End:body.Span.End;
    if(directives.Any(t=>t.SpanStart>=start && t.SpanStart<finish))
      return new {error="方法体内含编译指令，无法安全替换。"};
    return new {start,end=finish,line=body.GetLocation().GetLineSpan().StartLinePosition.Line+1,
      className=owner.Identifier.ValueText,@namespace=Ns(owner),method=input.name,parameters,async=true};
  }
  static object Inspect(Input input) {
    if(input.kind=="relocate"||input.kind=="objectOutput")return Relocate(input);
    if(input.kind=="behaviorBatch"){
      var names=input.key.Split(',').ToHashSet();
      return Enumerable.Range(0,input.bases.Length/2).Select(i=>{
        var result=Behavior(input.bases[i*2],input.bases[i*2+1],names,out var hooks);
        return new {result,hooks};
      }).ToArray();
    }
    if(input.kind=="structureBatch"){
      return input.bases.Select(text=>{
        var syntax=CSharpSyntaxTree.ParseText(text);
        var declarations=syntax.GetRoot().DescendantNodes().OfType<BaseTypeDeclarationSyntax>()
          .Select(n=>new {className=n.Identifier.ValueText,@namespace=Ns(n),
            line=n.Identifier.GetLocation().GetLineSpan().StartLinePosition.Line+1,
            members=Outline(n).ToArray(),partial=n.Modifiers.Any(K.PartialKeyword),kind=n.Kind().ToString()}).ToArray();
        return new {declarations,parseFailed=syntax.GetDiagnostics().Any(d=>d.Severity==DiagnosticSeverity.Error)};
      }).ToArray();
    }
    var tree=CSharpSyntaxTree.ParseText(input.source);
    var root=tree.GetRoot();
    if(input.kind=="implementationDiff" && input.bases.Length==1){
      SyntaxTrivia[] Comments(SyntaxNode n)=>n.DescendantTrivia(descendIntoTrivia:true)
        .Where(t=>t.Kind() is K.SingleLineCommentTrivia or K.MultiLineCommentTrivia or
          K.SingleLineDocumentationCommentTrivia or K.MultiLineDocumentationCommentTrivia)
        .ToArray();
      var previous=CSharpSyntaxTree.ParseText(input.bases[0]).GetRoot();
      var before=Comments(previous);
      var after=Comments(root);
      for(var i=0;i<Math.Max(before.Length,after.Length);i++){
        if(i<before.Length && i<after.Length && before[i].ToFullString()==after[i].ToFullString())continue;
        var p=(i<after.Length?after[i]:before[i]).GetLocation().GetLineSpan().StartLinePosition;
        return new {error=$"禁止新增或更改原有注释。请核对第 {p.Line+1} 行第 {p.Character+1} 列。"};
      }
      string[] Directives(SyntaxNode n)=>n.DescendantTrivia().Where(t=>t.IsDirective || t.IsKind(K.DisabledTextTrivia))
        .Select(t=>t.ToFullString()).ToArray();
      if(!Directives(previous).SequenceEqual(Directives(root)))return new {error="禁止更改预处理指令及非活动分支。"};
    }
    if(tree.GetDiagnostics().Any(x=>x.Severity==DiagnosticSeverity.Error))return new {error="C# 语法不完整，不能确认位置。"};
    if(input.kind=="flowTarget")return FlowTarget(input,(CompilationUnitSyntax)root);
    if(input.kind=="implementationDiff"){
      var unit=(CompilationUnitSyntax)root;
      if(unit.AttributeLists.Any() || unit.Members.OfType<GlobalStatementSyntax>().Any() ||
         root.DescendantTrivia(descendIntoTrivia:true).Any(t=>t.IsDirective && t.GetStructure() is not (NullableDirectiveTriviaSyntax or RegionDirectiveTriviaSyntax or EndRegionDirectiveTriviaSyntax or PragmaWarningDirectiveTriviaSyntax)) ||
         root.DescendantNodes().OfType<UsingDirectiveSyntax>().Any(u=>u.GlobalKeyword.RawKind!=0||u.Alias!=null) ||
         root.DescendantNodes().OfType<DelegateDeclarationSyntax>().Any() ||
         root.DescendantTokens().Any(t=>t.IsKind(K.UnsafeKeyword)||t.IsKind(K.ExternKeyword)))
        return new {error="本文件含全局语句、别名、特殊指令或不支持的声明，需手动核对。"};
      var declarations=root.DescendantNodes().OfType<BaseTypeDeclarationSyntax>()
        .Where(n=>!n.Ancestors().OfType<TypeDeclarationSyntax>().Any()).ToArray();
      if(declarations.Length!=1 || declarations[0] is not ClassDeclarationSyntax main)
        return new {error="AI 写入仅支持有唯一顶层类的 C# 文件。"};
      return new {name=main.Identifier.ValueText,ns=Ns(main),
        structure=string.Join(" ",root.DescendantTokens().Select(t=>t.IsKind(K.NumericLiteralToken)?"#":t.Text)),
        header=string.Join(" ",main.DescendantTokens().TakeWhile(t=>t!=main.OpenBraceToken).Select(t=>t.Text))};
    }
    if(root.ContainsDirectives||root.DescendantNodes().OfType<UsingDirectiveSyntax>().Any(x=>x.Alias!=null))return new {error="存在预处理指令或别名，无法保证类型和作用域。"};
    var types=root.DescendantNodes().OfType<BaseTypeDeclarationSyntax>().ToArray();
    var found=types.Where(n=>n.Identifier.ValueText==input.name && (input.ns==null||Ns(n)==input.ns)).ToList();
    if(found.Count!=1 || found[0] is not ClassDeclarationSyntax c || c.Ancestors().OfType<TypeDeclarationSyntax>().Any()
        || c.Modifiers.Any(K.PartialKeyword)||c.Modifiers.Any(K.AbstractKeyword)||c.TypeParameterList!=null)
      return new {error="类型、命名空间不唯一，或不是独立的完整实现。"};
    if(input.kind.StartsWith("entryLogic:")){
      var kind=input.kind.Substring("entryLogic:".Length);
      if((kind=="mechanism"||kind=="monsterRule")&&c.BaseList!=null)
        return new {error="不能从通用机制或规则修改其他内容的实现。请在对应内容页编辑。"};
      return Logic(c,kind);
    }
    string model=c.BaseList?.Types.FirstOrDefault()?.Type switch {
      IdentifierNameSyntax id=>id.Identifier.ValueText,
      GenericNameSyntax g when g.Identifier.ValueText=="ModCharacterTemplate" && g.Arity==3 => g.Identifier.ValueText,
      _=>""
    };
    if(input.kind=="cards"){
      model=CardModel(input,c,model,types);
      if(model=="")return new {rows=Array.Empty<object>(),ns=Ns(c),model,warning="无法确认卡牌基类及构造参数原样转发，请切换到「内嵌源码」核对实现。"};
    }
    bool valid=input.kind switch {
      "character"=>model is "ModCharacterTemplate" or "PlaceholderCharacterModel" or "CharacterModel" or "CustomCharacterModel",
      "cards"=>CardRoot(model),
      "powers"=>model is "PowerModel" or "CustomPowerModel" or "ModPowerTemplate" or "ModTemporaryAppliedPowerTemplate",
      "relics"=>model is "RelicModel" or "CustomRelicModel" or "ModRelicTemplate",
      "potions"=>model is "PotionModel" or "CustomPotionModel" or "ModPotionTemplate",
      "events"=>model is "EventModel" or "CustomEventModel" or "ModEventTemplate",
      "enchantments"=>model is "EnchantmentModel" or "CustomEnchantmentModel" or "ModEnchantmentTemplate",
      "ancient"=>model is "AncientModel" or "CustomAncientModel" or "ModAncientTemplate",
      "monster"=>model is "MonsterModel" or "CustomMonsterModel" or "ModMonsterTemplate",
      "orb"=>model is "OrbModel" or "CustomOrbModel" or "ModOrbTemplate",
      "variables"=>model=="DynamicVar",
      "mechanism"=>c.BaseList==null,
      _=>false
    };
    if(!valid || types.Any(n=>n.Identifier.ValueText==model))return new {error="未知或被重新定义的基类，无法确定字段含义。"};
    var rows=new List<object>();
    var tokens=c.DescendantTokens().Where(t=>t.IsKind(K.IdentifierToken)).ToLookup(t=>t.ValueText);
    var properties=c.Members.OfType<PropertyDeclarationSyntax>().ToList();
    var methods=c.Members.OfType<MethodDeclarationSyntax>().ToList();
    var constructors=c.Members.OfType<ConstructorDeclarationSyntax>().Where(x=>!x.Modifiers.Any(K.StaticKeyword)).ToList();
    var constants=c.Members.OfType<FieldDeclarationSyntax>().Where(f=>f.Modifiers.Any(K.PrivateKeyword)&&f.Modifiers.Any(K.ConstKeyword)&&f.Declaration.Variables.Count==1).ToList();
    void Add(string key,ExpressionSyntax expr,SyntaxNode owner,string declared="int",bool ok=true) {
      // Chasing a private constant is only safe with exactly its declaration
      // and one use in this non-partial class (also count nested scopes).
      if(expr is IdentifierNameSyntax id && tokens[id.Identifier.ValueText].Count()==2){
        var unique=constants.Where(f=>(f.Declaration.Type.ToString()==declared ||
          input.kind=="cards" && declared=="decimal" && f.Declaration.Type.ToString()=="int") && f.Declaration.Variables[0].Identifier.ValueText==id.Identifier.ValueText).ToList();
        if(unique.Count==1)expr=unique[0].Declaration.Variables[0].Initializer?.Value;
      }
      SyntaxNode point=expr??owner;
      string suffix="";
      object value=null;
      if(ok && expr is LiteralExpressionSyntax lit && lit.IsKind(K.NumericLiteralExpression) && declared is "int" or "decimal"){
        string raw=lit.Token.Text;
        if(declared=="decimal" && (raw.EndsWith("m")||raw.EndsWith("M"))){suffix=raw[^1..];raw=raw[..^1];}
        if(int.TryParse(raw,out int num)&&num>=0&&num.ToString()==raw)value=num;
      }else if(ok && expr is MemberAccessExpressionSyntax member && member.Expression is IdentifierNameSyntax en
          && en.Identifier.ValueText==declared && member.IsKind(K.SimpleMemberAccessExpression) && !types.Any(n=>n.Identifier.ValueText==declared)){
        point=member.Name;
        value=member.Name.Identifier.Text;
      }
      rows.Add(new {key,value,suffix,start=point.Span.Start,end=point.Span.End,line=point.GetLocation().GetLineSpan().StartLinePosition.Line+1});
    }
    foreach(var p in properties) {
      string key=p.Identifier.ValueText;
      var expr=p.ExpressionBody?.Expression;
      string declared=p.Type.ToString();
      bool ok=p.Modifiers.Any(K.OverrideKeyword)&&!p.Modifiers.Any(K.StaticKeyword)&&p.ExplicitInterfaceSpecifier==null;
      bool allowed=(input.kind,key) switch {
        ("character","StartingHp" or "StartingGold" or "MaxEnergy")=>declared=="int",
        ("powers","MaxStacks" or "InitialStacks" or "MaxAmount" or "InitialAmount")=>declared=="int",
        ("powers","Type")=>declared=="PowerType",
        ("powers","StackType")=>declared=="PowerStackType",
        ("relics","Rarity")=>declared=="RelicRarity",
        ("potions","Target")=>declared=="TargetType",
        ("potions","Usage")=>declared=="PotionUsage",
        ("enchantments","BonusDamage" or "BonusBlock" or "BonusAmount")=>declared is "int" or "decimal",
        ("ancient","OptionWeight")=>declared=="int",
        ("monster","MinInitialHp" or "MaxInitialHp" or "NormalHp" or "AscensionHp")=>declared=="int",
        ("orb","PassiveVal" or "EvokeVal")=>declared is "int" or "decimal",
        _=>false
      };
      if(allowed)Add(key,expr,p,declared,ok);
    }
    if(input.kind=="mechanism"){
      foreach(var f in constants.Where(f=>f.Declaration.Type.ToString()=="int")){
        var variable=f.Declaration.Variables[0];
        string name=variable.Identifier.ValueText;
        var uses=tokens[name].Where(t=>t!=variable.Identifier).ToList();
        Add("parameter."+name,variable.Initializer?.Value,f,"int",
          uses.Count==1 && uses[0].Parent is IdentifierNameSyntax access && access.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault()==c
          && access.Parent is not MemberAccessExpressionSyntax && access.Ancestors().Any(a=>a is MethodDeclarationSyntax or PropertyDeclarationSyntax));
      }
    }
    if(constructors.Count==1 && constructors[0] is var ctor && ctor.Identifier.ValueText==input.name &&
       ctor.Initializer is ConstructorInitializerSyntax init && init.IsKind(K.BaseConstructorInitializer)){
      var args=init.ArgumentList.Arguments;
      bool positional=args.All(Positional);
      if(input.kind=="cards" && positional && args.Count is 4 or 5 or 6 && ctor.ParameterList.Parameters.Count==0){
        bool x=tokens["HasEnergyCostX"].Any()||tokens["EnergyCost"].Any()||tokens["CostsX"].Any()||tokens["IsXCost"].Any();
        Add("Cost",args[0].Expression,ctor,"int",!x);
        Add("Type",args[1].Expression,ctor,"CardType");
        Add("Rarity",args[2].Expression,ctor,"CardRarity");
        Add("Target",args[3].Expression,ctor,"TargetType");
      }
      bool IsVariableKey(ExpressionSyntax expr){
        if(string.IsNullOrEmpty(input.key))return false;
        if(expr is IdentifierNameSyntax id && id.Identifier.ValueText=="Key"){
          var keys=c.Members.OfType<FieldDeclarationSyntax>().Where(f=>f.Declaration.Variables.Any(v=>v.Identifier.ValueText=="Key")).ToList();
          if(keys.Count!=1||!keys[0].Modifiers.Any(K.ConstKeyword)||keys[0].Declaration.Type.ToString()!="string"
            ||keys[0].Declaration.Variables.Count!=1||ctor.ParameterList.Parameters.Any(p=>p.Identifier.ValueText=="Key")
            ||properties.Any(p=>p.Identifier.ValueText=="Key"))return false;
          expr=keys[0].Declaration.Variables[0].Initializer?.Value;
        }
        return expr is LiteralExpressionSyntax keyLit && keyLit.IsKind(K.StringLiteralExpression) && keyLit.Token.ValueText==input.key;
      }
      if(input.kind=="variables" && positional && args.Count==2 && IsVariableKey(args[0].Expression)){
        var val=args[1].Expression;
        var pars=ctor.ParameterList.Parameters;
        if(pars.Count==0)Add("DefaultValue",val,ctor,"decimal");
        if(pars.Count==1 && pars[0].Type?.ToString()=="decimal" && val is IdentifierNameSyntax arg && arg.Identifier.ValueText==pars[0].Identifier.ValueText && tokens[arg.Identifier.ValueText].Count()==2)
          Add("DefaultValue",pars[0].Default?.Value,ctor,"decimal");
      }
    }
    if(input.kind=="cards"){
      var ups=methods.Where(m=>m.Identifier.ValueText=="OnUpgrade").ToList();
      var vars=properties.Where(p=>p.Identifier.ValueText=="CanonicalVars").ToList();
      bool single=vars.Count==1 && vars[0].Modifiers.Any(K.OverrideKeyword) && vars[0].Type.ToString()=="IEnumerable<DynamicVar>" &&
        !types.Any(t=>t.Identifier.ValueText is "DamageVar" or "BlockVar" or "PowerVar" or "DynamicVar");
      if(single && vars[0].ExpressionBody?.Expression is CollectionExpressionSyntax collection
          && collection.Elements.All(el=>el is ExpressionElementSyntax {Expression:ObjectCreationExpressionSyntax})){
        string PowerKey(GenericNameSyntax type,string name)=>
          type.Identifier.ValueText==name && type.Arity==1 && type.TypeArgumentList.Arguments[0] is IdentifierNameSyntax id
            ? "Power."+id.Identifier.ValueText : null;
        string VarKey(ObjectCreationExpressionSyntax v)=>v.Type switch {
          IdentifierNameSyntax id when id.Identifier.ValueText is "DamageVar" or "BlockVar" or "CardsVar" or "EnergyVar" or "HealVar"=>id.Identifier.ValueText[..^3],
          GenericNameSyntax g=>PowerKey(g,"PowerVar"),
          _=>null
        };
        // Even declarations we cannot edit can occupy the same runtime key.
        // Unknown keys must block numeric variable edits, not constructor edits.
        string SimpleName(TypeSyntax type)=>type switch {
          IdentifierNameSyntax id=>id.Identifier.ValueText,
          QualifiedNameSyntax {Right:IdentifierNameSyntax id}=>id.Identifier.ValueText,
          AliasQualifiedNameSyntax {Name:IdentifierNameSyntax id}=>id.Identifier.ValueText,
          _=>null
        };
        string ReservedName(ObjectCreationExpressionSyntax v){
          var type=v.Type is QualifiedNameSyntax qualified?qualified.Right:v.Type;
          if(type is GenericNameSyntax g && g.Identifier.ValueText=="PowerVar" && g.Arity==1)
            return SimpleName(g.TypeArgumentList.Arguments[0]);
          if(type is not IdentifierNameSyntax id || id.Identifier.ValueText!="DynamicVar" ||
             v.ArgumentList?.Arguments.Count!=2 || !v.ArgumentList.Arguments.All(Positional) || v.Initializer!=null)return null;
          var key=v.ArgumentList.Arguments[0].Expression;
          if(key is LiteralExpressionSyntax text && text.IsKind(K.StringLiteralExpression))return text.Token.ValueText;
          if(key is MemberAccessExpressionSyntax access && access.Name.ToString()=="Name" &&
             access.Expression is TypeOfExpressionSyntax t)return SimpleName(t.Type);
          if(key is InvocationExpressionSyntax call && call.Expression.ToString()=="nameof" && call.ArgumentList.Arguments.Count==1)
            return call.ArgumentList.Arguments[0].Expression switch {
              IdentifierNameSyntax symbol=>symbol.Identifier.ValueText,
              MemberAccessExpressionSyntax member=>member.Name.Identifier.ValueText,
              _=>null
            };
          return null;
        }
        string UpgradeKey(ExpressionSyntax expr){
          if(expr is MemberAccessExpressionSyntax access && access.Expression.ToString()=="DynamicVars" &&
             access.Name is IdentifierNameSyntax id)return id.Identifier.ValueText;
          if(expr is InvocationExpressionSyntax read && read.ArgumentList.Arguments.Count==0 &&
             read.Expression is MemberAccessExpressionSyntax lookup && lookup.Expression.ToString()=="DynamicVars" &&
             lookup.Name is GenericNameSyntax generic)return PowerKey(generic,"Power");
          return null;
        }
        // Match upgrades once by variable identity, not by position. A shared
        // or computed delta locks its own pair. Unknown control flow locks all.
        var changes=new List<(string key,ExpressionSyntax value)>();
        bool linear=true,calledBase=false;
        if(ups.Count>0 || tokens["UpgradeValueBy"].Any()){
          var up=ups.FirstOrDefault();
          linear=ups.Count==1 && up.Modifiers.Any(K.OverrideKeyword) && up.ReturnType.ToString()=="void" &&
            up.TypeParameterList==null && up.ParameterList.Parameters.Count==0 && up.Body!=null;
          if(up?.Body!=null)foreach(var stmt in up.Body.Statements){
            if(stmt is not ExpressionStatementSyntax {Expression:InvocationExpressionSyntax call} ||
               call.Expression is not MemberAccessExpressionSyntax fn){linear=false;break;}
            var args=call.ArgumentList.Arguments;
            if(fn.Expression is BaseExpressionSyntax && fn.Name.ToString()=="OnUpgrade" && !calledBase && args.Count==0){
              calledBase=true;
              continue;
            }
            var key=UpgradeKey(fn.Expression);
            if(fn.Name.ToString()!="UpgradeValueBy" || args.Count!=1 || !Positional(args[0]) || key==null){linear=false;break;}
            changes.Add((key,args[0].Expression));
          }
          linear &= changes.Count==tokens["UpgradeValueBy"].Count();
        }
        var items=collection.Elements.OfType<ExpressionElementSyntax>().Select(el=>(ObjectCreationExpressionSyntax)el.Expression).ToArray();
        var declared=items.ToLookup(VarKey);
        var reserved=declared[null].Select(ReservedName).ToHashSet();
        linear &= !reserved.Contains(null) && changes.All(change=>declared.Contains(change.key));
        foreach(var group in declared.Where(g=>g.Key!=null)){
          var key=group.Key;
          var isPower=key.StartsWith("Power.");
          if(!isPower && key is not ("Damage" or "Block"))continue;
          var name=isPower?key[6..]:key;
          var item=group.First();
          var amount=item.ArgumentList?.Arguments.FirstOrDefault();
          var delta=changes.Where(d=>d.key==key).Select(d=>d.value).ToArray();
          bool safe=linear && group.Count()==1 && !reserved.Contains(name) && !declared.Contains(isPower?name:"Power."+key) &&
            delta.Length<=1 && item.Initializer==null && amount!=null &&
            item.ArgumentList.Arguments.All(Positional) && (item.ArgumentList.Arguments.Count==1 || !isPower&&item.ArgumentList.Arguments.Count==2) &&
            (isPower || tokens[key+"Var"].Count()==1) && !collection.DescendantNodes().OfType<LiteralExpressionSyntax>().Any(s=>s.Token.ValueText==name);
          Add(key,amount?.Expression,item,"decimal",safe);
          if(delta.Length>0 || !safe)Add("Upgrade"+key,delta.FirstOrDefault(),item,"decimal",safe);
        }
      }
    }
    bool UniqueInitialOption(MethodDeclarationSyntax handler){
      // A private helper may be shared by several callbacks. Require its
      // single direct method-group reference inside the actual initial list.
      string name=handler.Identifier.ValueText;
      var stages=methods.Where(m=>m.Identifier.ValueText=="GenerateInitialOptions").ToList();
      if(handler.ParameterList.Parameters.Count!=0 || handler.TypeParameterList!=null || tokens[name].Count()!=2 ||
         stages.Count!=1 || !stages[0].Modifiers.Any(K.OverrideKeyword) || stages[0].ParameterList.Parameters.Count!=0 ||
         stages[0].ReturnType.ToString()!="IReadOnlyList<EventOption>" ||
         stages[0].ExpressionBody?.Expression is not CollectionExpressionSyntax list ||
         types.Any(t=>t.Identifier.ValueText=="EventOption") || methods.Any(m=>m.Identifier.ValueText=="InitialOptionKey"))return false;
      var ids=new HashSet<string>();
      bool foundHandler=false;
      foreach(var el in list.Elements){
        if(el is not ExpressionElementSyntax {Expression:ObjectCreationExpressionSyntax registration} ||
           registration.Type.ToString()!="EventOption" || registration.Initializer!=null ||
           registration.ArgumentList is not ArgumentListSyntax args || args.Arguments.Count!=3 || args.Arguments.Any(a=>a.NameColon!=null) ||
           args.Arguments[0].Expression is not ThisExpressionSyntax ||
           args.Arguments[1].Expression is not IdentifierNameSyntax reference ||
           args.Arguments[2].Expression is not InvocationExpressionSyntax lookup || lookup.Expression.ToString()!="InitialOptionKey" ||
           lookup.ArgumentList.Arguments.Count!=1 || lookup.ArgumentList.Arguments[0].Expression is not LiteralExpressionSyntax key ||
           !key.IsKind(K.StringLiteralExpression) || string.IsNullOrWhiteSpace(key.Token.ValueText) ||
           !ids.Add(key.Token.ValueText) || c.DescendantNodes().OfType<LiteralExpressionSyntax>().Count(x=>x.Token.ValueText==key.Token.ValueText)!=1)return false;
        if(reference.Identifier.ValueText==name)foundHandler=true;
      }
      return foundHandler && model=="ModEventTemplate";
    }
    foreach(var method in methods){
      string name=method.Identifier.ValueText;
      bool known=input.kind switch {
        "relics"=>method.Modifiers.Any(K.OverrideKeyword) && name is "BeforeCombatStart" or "AfterCombatStart" or "AfterTurnStart" or "AfterPlayerTurnStart" or "AfterCombatVictory" or "AfterCombatEnd" or "BeforeTurnStart",
        "potions"=>name=="OnUse" && method.Modifiers.Any(K.OverrideKeyword),
        "events"=>method.Modifiers.Any(K.PrivateKeyword),
        _=>false
      };
      if(!known)continue;
      bool simple=methods.Count(m=>m.Identifier.ValueText==name)==1 && method.Body!=null && method.Body.Statements.All(s=>s is ExpressionStatementSyntax)
        && method.ReturnType.ToString()=="Task" && !method.Modifiers.Any(K.StaticKeyword);
      foreach(var call in method.DescendantNodes().OfType<InvocationExpressionSyntax>()){
        var args=call.ArgumentList.Arguments;
        var (label,index)=(input.kind,call.Expression.ToString()) switch {
          ("relics","CreatureCmd.GainBlock")=>("Block",1),
          ("potions","CreatureCmd.Heal")=>("Heal",1),
          ("events","PlayerCmd.LoseGold")=>("GoldCost",0),
          _=>("",-1)
        };
        if(index<0)continue;
        bool exact=call.Parent is AwaitExpressionSyntax {Parent:ExpressionStatementSyntax line} && line.Parent==method.Body
          && args.All(a=>a.NameColon==null&&a.RefKindKeyword.RawKind==0) && !types.Any(t=>t.Identifier.ValueText is "CreatureCmd" or "PlayerCmd")
          && (label switch {
            "Block"=>args.Count==5 && args[0].Expression.ToString()=="Owner.Creature" && args[2].Expression.ToString()=="ValueProp.Move",
            "Heal"=>args.Count==2 && args[0].Expression.ToString()=="Owner.Creature",
            "GoldCost"=>args.Count==2 && args[1].Expression.ToString()=="Owner" && UniqueInitialOption(method),
            _=>false
          });
        Add(name+"."+label,args.ElementAtOrDefault(index)?.Expression,call,"decimal",simple&&exact);
      }
    }
    return new {rows,ns=Ns(c),model};
  }
}
`
