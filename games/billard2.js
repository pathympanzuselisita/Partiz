// Billard en équipes : 2 contre 2 (A1, B1, A2, B2 jouent à tour de rôle)
module.exports = require('./billard').make({ id: 'billard2', name: 'Billard 2v2', players: 4, teams: true, tagline: 'En équipes de deux' });
