# Parque dos Saguis — passeio 3D (web)

Jogo de mundo aberto, em 3ª/1ª pessoa, para apresentar o TFG *Parque dos Saguis*. O parque é linear e acompanha o Rio Pararangaba, em São José dos Campos.

## Rodar

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # gera dist/ (site estático, ~120 MB com os modelos)
npm run preview    # serve o dist/
```

A pasta `dist/` pode ser publicada em qualquer hospedagem estática (Netlify, GitHub Pages, servidor próprio). Os caminhos são relativos.

Parâmetros de URL úteis para apresentação:
- `?at=x,z,yaw`: posição inicial em metros.
- `t=18.5`: hora do dia.
- `rain=1`: chuva.
- `cam=2`: câmera aérea.
- `q=low|high`: qualidade.
- `autostart=1`: entra direto, sem a tela inicial.

## Controles
W A S D andar · Shift correr · Espaço pular · Mouse olhar · B bicicleta · F chutar bola · Q cair (ragdoll) · V câmera · E informações do setor · M mapa/teletransporte · T hora · R chuva · G qualidade · H ajuda

## Origem dos dados (fidelidade ao projeto)
- **Modelos 3D**: os dois arquivos SketchUp da autora, exportados pela API C do SketchUp (`tools/skp/skpexport.c`). A conversão para GLB fica em `tools/skp/convert.py` e `tools/skp/optimize.mjs`.
  - Os modelos foram registrados sobre a implantação geral por correlação de imagem (`register.py`).
  - Cada arquivo traz o parque inteiro como base. Para não duplicar nada, o trecho Nova Detroit vem de `detroit` (norte da Av. Pedro Friggi) e o restante vem de `pararangaba`.
- **Implantação** (prancha 3): relevo do entorno, rede de caminhos usada pelos visitantes, árvores por espécie (só onde o modelo não tem vegetação), luminárias, minimapa (`tools/build_data.py`).
- **Passarela sobre a avenida**: o componente `passarela_avenida` está vazio nos arquivos SketchUp. Ela foi modelada a partir do memorial e da prancha 5:
  - treliça metálica, vão de ~40 m, piso a +6,75 m;
  - torres de rampa em concreto de 7,20 m com inclinação de 8,33 %;
  - policarbonato colorido com recorte orgânico.
- **Textos dos setores**: memorial do TCC (`src/sectors.js`).
- **Campo de futebol existente**: no SketchUp a superfície usa o material `TINTABRANCA`. No jogo ela recebe gramado natural, como na implantação e na perspectiva da prancha 3.
- **Entorno** (casas, trânsito): é contexto ilustrativo, sem projeto.

## Regerar os dados
Requer o SketchUp instalado (para a API) e Python com numpy/opencv/scipy/pillow/pymupdf.

```bash
cd tools/skp && sh build.sh
./skpexport ~/Downloads/parque_pararangaba_detroit_4.skp out_detroit
./skpexport ~/Downloads/parque_pararangaba_pararangaba_4.skp out_pararangaba
python convert.py detroit raw_detroit.glb ../../public/data
node optimize.mjs raw_detroit.glb ../../public/models/detroit.glb 5000
# (idem para pararangaba)
cd .. && python build_data.py src ../public/data
```
