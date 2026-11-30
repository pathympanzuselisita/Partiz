const list = [
  require('./morpion'),
  require('./puissance4'),
  require('./pipopipette'),
  require('./dames'),
  require('./billard'),
  require('./billard2'),
  require('./couleurs'),
  require('./menteur'),
  require('./loupgarou'),
];
module.exports = Object.fromEntries(list.map(g => [g.id, g]));
