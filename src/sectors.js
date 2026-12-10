// Setores da implantação (legenda da prancha) com posições no mundo (m) e textos do memorial (TCC).
// x = leste, z = sul (y para cima). Raio = área de detecção do setor.
export const SECTORS = [
  { n: 1, t: 'Meia quadra de basquete', p: [43.2, -476.4], r: 18, area: 'Nova Detroit',
    d: ['Meias quadras de basquete integradas ao conjunto esportivo que se concentra ao redor do campo de futebol existente.'] },
  { n: 2, t: 'Anfiteatro alagável e horta comunitária', p: [33.4, -509.3], r: 22, area: 'Nova Detroit',
    d: ['Próximo à escola de ensino fundamental e aproveitando o desnível natural do terreno, o anfiteatro alagável (Ø 30 m, palco de 15 m, cinco degraus de 0,40 m e 2,00 m de profundidade) auxilia na drenagem das águas pluviais durante chuvas intensas.',
      'A horta comunitária é destinada ao cultivo e a atividades educativas: os dois espaços apoiam a educação ambiental das escolas do entorno. Pressione R para ver a chuva encher o anfiteatro.'] },
  { n: 3, t: 'Academia ao ar livre', p: [4.2, -526], r: 12, area: 'Nova Detroit',
    d: ['Equipamentos de ginástica ao ar livre junto aos percursos de caminhada e corrida.'] },
  { n: 4, t: 'Espaço canino', p: [-9.0, -531.2], r: 13, area: 'Nova Detroit',
    d: ['Área cercada para cães, com equipamentos de agilidade e bebedouro.'] },
  { n: 5, t: 'Quadras poliesportivas', p: [-82.0, -517.8], r: 18, area: 'Nova Detroit', alt: [[-206.7, 371.7]],
    d: ['Quadras poliesportivas e de areia que ampliam a oferta de esporte do bairro. As quadras de areia têm areia lavada sobre manta geotêxtil e brita: a água infiltra sem tubulação drenante.'] },
  { n: 6, t: 'Edificação administrativa e de apoio', p: [-63.6, -484.6], r: 12, area: 'Nova Detroit',
    d: ['Edificação de apoio ao campo, com vestiários, sanitários públicos, coordenação e apoio às atividades, principalmente durante torneios e eventos esportivos da comunidade.'] },
  { n: 7, t: 'Campo de futebol existente', p: [-44.3, -461.5], r: 40, area: 'Nova Detroit',
    d: ['O campo de futebol usado pela comunidade foi mantido e integrado ao parque. Ao seu redor concentram-se playgrounds, quadras e espaços de convivência.'] },
  { n: 8, t: 'Piscina vertical', p: [-132.8, -466.2], r: 12, area: 'Nova Detroit',
    d: ['Equipamento lúdico de recreação junto aos playgrounds.'] },
  { n: 9, t: 'Playground acessível', p: [-115.6, -436.9], r: 14, area: 'Nova Detroit',
    d: ['Playground com equipamentos inclusivos, previsto segundo a ABNT NBR 9050 e a Lei Brasileira de Inclusão, para diferentes idades e condições de mobilidade.'] },
  { n: 10, t: 'Playground em piso EPDM', p: [-113.8, -420.6], r: 10, area: 'Nova Detroit',
    d: ['Piso emborrachado EPDM: superfícies coloridas e lúdicas que absorvem impactos (ABNT NBR 16071).'] },
  { n: 11, t: 'Playground em grama sintética', p: [-95.3, -413.2], r: 10, area: 'Nova Detroit',
    d: ['Grama sintética como superfície de amortecimento para o playground infantil.'] },
  { n: 12, t: 'Playground de areia', p: [-80.1, -390.4], r: 10, area: 'Nova Detroit',
    d: ['Camada de areia lavada, manta geotêxtil permeável e brita sobre o solo natural: o sistema favorece a infiltração da água, próximo ao Rio Pararangaba e à APP.'] },
  { n: 13, t: 'Decks de madeira plástica', p: [-76.1, -235.3], r: 14, area: 'Trecho central', alt: [[-139.1, 364.1]],
    d: ['Decks em madeira plástica com espaçamento entre as peças para a passagem da água, sobre estrutura de sustentação, brita graduada e manta geotêxtil.',
      'Junto com os pergolados, criam pontos de descanso e convivência ao longo dos caminhos.'] },
  { n: 14, t: 'Passarela sobre a Av. Pedro Friggi', p: [-92.0, -120.7], r: 24, area: 'Travessia',
    d: ['A avenida arterial era uma barreira física que interrompia o parque. A passarela reconecta os dois trechos.',
      'Treliça metálica com rampas de acesso em concreto. O fechamento lateral da passarela superior usa painéis de policarbonato translúcido colorido, com desenhos orgânicos que acompanham os caminhos.'] },
  { n: 15, t: 'Nascentes e habitat do sagui', p: [-210.0, 165.8], r: 40, area: 'Trecho central',
    d: ['No trecho central, mais estreito, estão duas nascentes. É o foco do habitat do sagui-caveirinha, por isso as intervenções são mínimas e os caminhos acompanham o curso d’água.',
      'A recuperação da mata ciliar com espécies nativas favorece corredores ecológicos para a fauna.'] },
  { n: 16, t: 'Espaço multiuso', p: [-213.0, 241.2], r: 24, area: 'Jd. Pararangaba',
    d: ['Área para feiras, eventos e atividades comunitárias, para que os bairros do entorno usem o parque de outras formas.'] },
];

export const PARK_INFO = {
  t: 'Parque dos Saguis',
  d: ['Parque linear ao longo do Rio Pararangaba. Ele conecta os bairros Jardim Nova Detroit, Jardim Pararangaba e Jardim Califórnia por caminhos, passarelas e espaços públicos de lazer.',
    'Os caminhos orgânicos usam piso fulget drenante, percorrem as duas margens e se ligam por passarelas. A vegetação existente foi preservada e a mata ciliar é recuperada com espécies nativas.'],
};

export const SPECIES = {
  pitanga: 'Pitangueira', araca: 'Araçá', jabuticaba: 'Jabuticabeira', uvaia: 'Uvaia', cambuci: 'Cambuci',
  inga: 'Ingá-do-brejo', tapia: 'Tapiá', sangra: 'Sangra-d’água', manaca: 'Manacá-da-serra', acoita: 'Açoita-cavalo',
  suina: 'Suinã', copaiba: 'Copaíba', quaresmeira: 'Quaresmeira', ipe: 'Ipê-amarelo', existente: 'Árvore existente',
};

// pontos de partida
export const SPAWN = { x: 20, z: -490, yaw: 2.5 };
