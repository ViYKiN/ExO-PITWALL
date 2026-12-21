import pathlib,re,json
root=next(pathlib.Path('/tmp/exore').glob('*/Race_Element.Data.ACC/SetupParser'))
out=pathlib.Path('/tmp/exov/src/setupEngine')
f=(root/'ConversionFactory.cs').read_text(encoding='utf-8-sig'); names=dict((b,a) for a,b in re.findall(r'\{"([^"]+)",\s*(\w+)\s*\}',f)); print(len(names))
methods=['Camber','Caster','Toe','AntiRollBarFront','AntiRollBarRear','BrakeBias','BrakePower','BumpstopRange','BumpstopRate','PreloadDifferential','SteeringRatio','WheelRate','BrakeDucts','RearWing','RideHeight','Splitter','BumpSlow','BumpFast','ReboundSlow','ReboundFast']
def expr(s):
 s=s.strip().replace('(int)wheel','wheel').replace('Math.Round','round').replace('casters[^1]','casters[casters.length-1]').replace('casters.Length','casters.length'); s=re.sub(r'(?<=\d)[df]\b','',s); return s
lines=['// SPDX-License-Identifier: GPL-3.0-only','// Port of Race Element SetupParser car converters; see accompanying LICENSE and original sources.','const round = (n,d) => Number(n.toFixed(d));','export const raceCars = {']
for p in sorted((root/'Cars').rglob('*.cs')):
 s=re.sub(r'/\*.*?\*/|//[^\n]*','',p.read_text(encoding='utf-8-sig'),flags=re.S); model=re.search(r'CarModel\s*=>\s*CarModels\.(\w+)',s).group(1); key=names[model]; lines.append(f'{json.dumps(key)}: (() => {{');
 for name,arr in dict(re.findall(r'(?:int|double)\[\]\s+(\w+)\s*=\s*\[([^\]]*)\]',s)).items(): lines.append(f'const {name} = [{arr}];')
 lines.append('return {'); lines.append('pressureMin: '+('17' if 'DryTyreCompounds.DHF2023_GT4' in s else '20.3')+',');
 for m in methods:
  match=re.search(r' (?:public (?:override )?)?(?:int|double) (?:IDamperSetup\.)?'+m+r'\(([^)]*)\)\s*\{',s)
  if not match:
   if m in methods[-4:]: lines.append(f'{m}: (rawValue,wheel) => rawValue[wheel],'); continue
   raise Exception((p,m))
  start=match.end(); end=start; depth=1
  while depth:
   depth+=(s[end]=='{')-(s[end]=='}');end+=1
  body=s[start:end-1].strip(); args=', '.join(x.strip().split()[-1] for x in match.group(1).split(','));
  if 'switch' in body:
   cases=re.findall(r'case Position\.(Front|Rear):\s*return\s+([^;]+);',body) or re.findall(r'Position\.(Front|Rear)\s*=>\s*([^,\n]+(?:,\s*2\))?)',body)
   # switch expressions containing Math.Round comma
   if '=>' in body: cases=re.findall(r'Position\.(Front|Rear)\s*=>\s*(.*?),?\s*\n',body)
   if len(cases)!=2: raise Exception((p,m,body,cases))
   d=dict(cases); cond='position === 0' if 'position' in args else 'wheel < 2'; body=f'return {cond} ? {expr(d["Front"].rstrip(","))} : {expr(d["Rear"].rstrip(","))};'
  else: body=expr(body)
  lines.append(f'{m}: ({args}) => {{ {body} }},')
 lines.append('}; })(),')
lines.append('};'); (out/'raceCars.js').write_text('\n'.join(lines)); print('cars',len(list((root/'Cars').rglob('*.cs'))))
