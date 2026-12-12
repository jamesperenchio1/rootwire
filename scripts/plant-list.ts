import { plants } from '../src/catalog'
console.log(JSON.stringify(plants.map((p) => ({ id: p.id, common: p.common, sci: p.scientific, cat: p.category }))))
