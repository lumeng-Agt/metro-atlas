from pathlib import Path
from fontTools import subset
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.ttLib import TTFont
root=Path(__file__).resolve().parents[1]/'unity/Assets/Metro'
text=''.join(p.read_text(encoding='utf-8') for p in [*root.glob('*.cs'),root/'Resources/Metro.uxml',root/'../MetroCore/ShenzhenOpening.cs',root/'../MetroCore/Eras.cs'])
text+=(root/'../../../data/compiled/city_profile.json').read_text(encoding='utf-8')
text+='×￥−·…'
text+='罗湖国贸老街大剧院科学馆华强路岗厦会展中心购物公园香蜜湖车公庙竹子林侨城东华侨城世界之窗南山塘朗山梧桐山羊台山七娘山福田区深圳北站近景夜景日景城区全市街区'
font=TTFont('C:/Windows/Fonts/NotoSansSC-VF.ttf')
s=subset.Subsetter()
s.populate(unicodes=set(range(32,127)) | set(map(ord,text)))
s.subset(font)
instantiateVariableFont(font,{'wght':500},inplace=True)
font.save(root/'Resources/Transit.ttf')

