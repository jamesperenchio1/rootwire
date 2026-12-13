/**
 * Landscape plants: the design side of planting. Mature size, sun, water, climate, habit and flowering, so the
 * review can say "this tree will outgrow that spot" or "these share water needs: one irrigation zone".
 *
 * Edible crops live in `catalog/plants.ts` with the growth model; entries here with `cropId` point at one, and
 * `landscapeOf()` derives the design facts for any crop without an entry. Values are typical garden-grown sizes
 * (not wild maxima) from general horticultural references; `estimate` marks rough ones.
 */
import { z } from 'zod'
import { getPlant } from '@/catalog'

export const PlantForm = z.enum(['tree', 'palm', 'shrub', 'hedge', 'grass', 'groundcover', 'perennial', 'climber', 'aquatic', 'succulent', 'bamboo', 'fern', 'annual'])

export const LandscapePlant = z.object({
  id: z.string(),
  common: z.string(),
  scientific: z.string(),
  form: PlantForm,
  /** mature height and spread, metres */
  height: z.number().positive(),
  spread: z.number().positive(),
  /** years to reach roughly mature size */
  yearsToMature: z.number().positive().default(10),
  growth: z.enum(['slow', 'medium', 'fast']).default('medium'),
  sun: z.enum(['full', 'part', 'shade']),
  /** tolerates shade even when it prefers sun */
  shadeTolerant: z.boolean().default(false),
  water: z.enum(['low', 'medium', 'high']),
  /** coldest it survives, °C */
  minTempC: z.number(),
  climates: z.array(z.enum(['tropical', 'subtropical', 'mediterranean', 'temperate', 'cold', 'arid'])).min(1),
  evergreen: z.boolean(),
  /** flowering months 1..12 (empty: not grown for flowers) */
  flowers: z.array(z.number().int().min(1).max(12)).default([]),
  flowerColor: z.string().optional(),
  foliage: z.string(),
  /** how far roots/branches threaten paving, pipes and foundations */
  rootRisk: z.enum(['low', 'medium', 'high']).default('low'),
  maintenance: z.enum(['low', 'medium', 'high']).default('medium'),
  indoor: z.boolean().default(false),
  /** links to a crop in catalog/plants.ts */
  cropId: z.string().optional(),
  /** words matched against a style's `planting` */
  tags: z.array(z.string()).default([]),
  estimate: z.boolean().default(false),
})

export type PlantForm = z.infer<typeof PlantForm>
export type LandscapePlant = z.infer<typeof LandscapePlant>
type In = z.input<typeof LandscapePlant>

const T = (x: In) => x

const inputs: In[] = [
  // ---- trees
  T({ id: 'lp-japanese-maple', common: 'Japanese maple', scientific: 'Acer palmatum', form: 'tree', height: 5, spread: 5, yearsToMature: 20, growth: 'slow', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -20, climates: ['temperate', 'cold'], evergreen: false, foliage: '#A23B2C', rootRisk: 'low', cropId: 'maple', tags: ['maple', 'japanese', 'sculptural'] }),
  T({ id: 'lp-oak', common: 'English oak', scientific: 'Quercus robur', form: 'tree', height: 20, spread: 18, yearsToMature: 60, growth: 'slow', sun: 'full', water: 'medium', minTempC: -30, climates: ['temperate', 'cold'], evergreen: false, foliage: '#4E6B32', rootRisk: 'high', maintenance: 'low', cropId: 'oak', tags: ['native', 'shade tree'] }),
  T({ id: 'lp-birch', common: 'Silver birch', scientific: 'Betula pendula', form: 'tree', height: 15, spread: 6, yearsToMature: 20, growth: 'fast', sun: 'full', water: 'medium', minTempC: -40, climates: ['temperate', 'cold'], evergreen: false, foliage: '#7C9A4A', rootRisk: 'medium', cropId: 'birch', tags: ['birch', 'scandinavian', 'native'] }),
  T({ id: 'lp-pine', common: 'Scots pine', scientific: 'Pinus sylvestris', form: 'tree', height: 15, spread: 8, yearsToMature: 30, growth: 'medium', sun: 'full', water: 'low', minTempC: -40, climates: ['temperate', 'cold'], evergreen: true, foliage: '#35523A', rootRisk: 'medium', maintenance: 'low', cropId: 'pine', tags: ['pine', 'evergreen', 'japanese'] }),
  T({ id: 'lp-olive', common: 'Olive', scientific: 'Olea europaea', form: 'tree', height: 6, spread: 6, yearsToMature: 25, growth: 'slow', sun: 'full', water: 'low', minTempC: -8, climates: ['mediterranean', 'subtropical', 'arid'], evergreen: true, foliage: '#8D9A7A', rootRisk: 'medium', maintenance: 'low', cropId: 'olive', tags: ['olive', 'mediterranean', 'drought', 'architectural'] }),
  T({ id: 'lp-frangipani', common: 'Frangipani', scientific: 'Plumeria rubra', form: 'tree', height: 5, spread: 5, yearsToMature: 10, growth: 'medium', sun: 'full', water: 'low', minTempC: 5, climates: ['tropical', 'subtropical'], evergreen: false, flowers: [3, 4, 5, 6, 7, 8, 9, 10], flowerColor: '#F6E7B8', foliage: '#4F7A3B', rootRisk: 'low', maintenance: 'low', tags: ['frangipani', 'tropical', 'flowering', 'modern-thai'] }),
  T({ id: 'lp-jacaranda', common: 'Jacaranda', scientific: 'Jacaranda mimosifolia', form: 'tree', height: 12, spread: 10, yearsToMature: 15, growth: 'fast', sun: 'full', water: 'medium', minTempC: -3, climates: ['subtropical', 'mediterranean'], evergreen: false, flowers: [10, 11, 4, 5], flowerColor: '#8F7BC8', foliage: '#5F8A3E', rootRisk: 'high', tags: ['flowering', 'shade tree'] }),
  T({ id: 'lp-rain-tree', common: 'Rain tree', scientific: 'Samanea saman', form: 'tree', height: 20, spread: 30, yearsToMature: 25, growth: 'fast', sun: 'full', water: 'medium', minTempC: 8, climates: ['tropical'], evergreen: true, flowers: [3, 4, 5], flowerColor: '#E79AB4', foliage: '#4E7A35', rootRisk: 'high', tags: ['tropical', 'shade tree'] }),
  T({ id: 'lp-crepe-myrtle', common: 'Crepe myrtle', scientific: 'Lagerstroemia indica', form: 'tree', height: 5, spread: 4, yearsToMature: 8, growth: 'medium', sun: 'full', water: 'low', minTempC: -15, climates: ['subtropical', 'temperate', 'mediterranean', 'tropical'], evergreen: false, flowers: [6, 7, 8, 9], flowerColor: '#D9548A', foliage: '#4F6F3A', rootRisk: 'low', maintenance: 'low', tags: ['flowering', 'drought'] }),
  T({ id: 'lp-magnolia', common: 'Southern magnolia', scientific: 'Magnolia grandiflora', form: 'tree', height: 15, spread: 9, yearsToMature: 25, growth: 'slow', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -15, climates: ['subtropical', 'temperate'], evergreen: true, flowers: [5, 6, 7], flowerColor: '#F5F1E4', foliage: '#2F4D2B', rootRisk: 'medium', tags: ['flowering', 'traditional', 'evergreen'] }),
  T({ id: 'lp-lemon', common: 'Lemon', scientific: 'Citrus limon', form: 'tree', height: 3, spread: 3, yearsToMature: 6, growth: 'medium', sun: 'full', water: 'medium', minTempC: -2, climates: ['mediterranean', 'subtropical', 'tropical'], evergreen: true, flowers: [3, 4, 5], flowerColor: '#FFFFFF', foliage: '#3F6B30', rootRisk: 'low', cropId: 'lemon-dwarf', tags: ['citrus', 'mediterranean', 'fruit'] }),
  T({ id: 'lp-mango', common: 'Mango', scientific: 'Mangifera indica', form: 'tree', height: 12, spread: 10, yearsToMature: 15, growth: 'medium', sun: 'full', water: 'medium', minTempC: 2, climates: ['tropical', 'subtropical'], evergreen: true, foliage: '#2F5A2C', rootRisk: 'high', cropId: 'mango', tags: ['tropical', 'fruit', 'shade tree'] }),
  T({ id: 'lp-italian-cypress', common: 'Italian cypress', scientific: 'Cupressus sempervirens', form: 'tree', height: 12, spread: 1.5, yearsToMature: 15, growth: 'medium', sun: 'full', water: 'low', minTempC: -12, climates: ['mediterranean', 'temperate', 'arid'], evergreen: true, foliage: '#2E4A2E', rootRisk: 'low', maintenance: 'low', tags: ['cypress', 'mediterranean', 'architectural', 'screen'] }),
  // ---- palms
  T({ id: 'lp-foxtail-palm', common: 'Foxtail palm', scientific: 'Wodyetia bifurcata', form: 'palm', height: 10, spread: 4, yearsToMature: 12, growth: 'medium', sun: 'full', water: 'medium', minTempC: 0, climates: ['tropical', 'subtropical'], evergreen: true, foliage: '#5A8A3A', rootRisk: 'low', tags: ['palm', 'tropical', 'resort'] }),
  T({ id: 'lp-royal-palm', common: 'Royal palm', scientific: 'Roystonea regia', form: 'palm', height: 20, spread: 6, yearsToMature: 20, growth: 'fast', sun: 'full', water: 'high', minTempC: 2, climates: ['tropical'], evergreen: true, foliage: '#4E7A35', rootRisk: 'medium', tags: ['palm', 'tropical', 'avenue'] }),
  T({ id: 'lp-chinese-fan-palm', common: 'Chinese fan palm', scientific: 'Livistona chinensis', form: 'palm', height: 8, spread: 4, yearsToMature: 15, growth: 'slow', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -5, climates: ['tropical', 'subtropical', 'mediterranean'], evergreen: true, foliage: '#5F8A45', rootRisk: 'low', maintenance: 'low', tags: ['palm', 'tropical'] }),
  T({ id: 'lp-date-palm', common: 'Date palm', scientific: 'Phoenix dactylifera', form: 'palm', height: 15, spread: 7, yearsToMature: 20, growth: 'slow', sun: 'full', water: 'low', minTempC: -6, climates: ['arid', 'mediterranean', 'subtropical'], evergreen: true, foliage: '#7A8F66', rootRisk: 'medium', maintenance: 'medium', tags: ['palm', 'drought', 'mediterranean'] }),
  T({ id: 'lp-banana', common: 'Banana', scientific: 'Musa acuminata', form: 'perennial', height: 4, spread: 3, yearsToMature: 2, growth: 'fast', sun: 'full', water: 'high', minTempC: 2, climates: ['tropical', 'subtropical'], evergreen: true, foliage: '#5E9A3A', rootRisk: 'low', maintenance: 'medium', cropId: 'banana-dwarf', tags: ['banana', 'tropical', 'fruit'] }),
  // ---- shrubs and hedges
  T({ id: 'lp-boxwood', common: 'Boxwood', scientific: 'Buxus sempervirens', form: 'hedge', height: 1, spread: 0.8, yearsToMature: 8, growth: 'slow', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -20, climates: ['temperate', 'mediterranean'], evergreen: true, foliage: '#2F5A2C', maintenance: 'high', tags: ['boxwood', 'hedge', 'traditional', 'formal'] }),
  T({ id: 'lp-murraya', common: 'Orange jessamine', scientific: 'Murraya paniculata', form: 'hedge', height: 2.5, spread: 1.5, yearsToMature: 5, growth: 'medium', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -2, climates: ['tropical', 'subtropical'], evergreen: true, flowers: [9, 10, 11, 12, 1, 2, 3], flowerColor: '#FFFFFF', foliage: '#2F5A2C', maintenance: 'medium', tags: ['hedge', 'screen', 'tropical', 'fragrant'] }),
  T({ id: 'lp-lilly-pilly', common: 'Lilly pilly', scientific: 'Syzygium australe', form: 'hedge', height: 4, spread: 2, yearsToMature: 6, growth: 'fast', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -3, climates: ['subtropical', 'mediterranean', 'tropical'], evergreen: true, foliage: '#3E6B2E', maintenance: 'medium', tags: ['hedge', 'screen', 'privacy'] }),
  T({ id: 'lp-privet', common: 'Privet', scientific: 'Ligustrum ovalifolium', form: 'hedge', height: 3, spread: 1.5, yearsToMature: 5, growth: 'fast', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -20, climates: ['temperate', 'cold'], evergreen: true, foliage: '#3F6A2D', rootRisk: 'medium', maintenance: 'high', tags: ['hedge', 'screen', 'privacy', 'formal'] }),
  T({ id: 'lp-hydrangea', common: 'Hydrangea', scientific: 'Hydrangea macrophylla', form: 'shrub', height: 1.5, spread: 1.5, yearsToMature: 4, growth: 'medium', sun: 'part', shadeTolerant: true, water: 'high', minTempC: -20, climates: ['temperate', 'subtropical'], evergreen: false, flowers: [6, 7, 8, 9], flowerColor: '#8BA7D9', foliage: '#4E7A35', maintenance: 'medium', tags: ['hydrangea', 'flowering', 'coastal', 'farmhouse'] }),
  T({ id: 'lp-rose', common: 'Shrub rose', scientific: 'Rosa', form: 'shrub', height: 1.2, spread: 1, yearsToMature: 3, growth: 'medium', sun: 'full', water: 'medium', minTempC: -25, climates: ['temperate', 'mediterranean'], evergreen: false, flowers: [5, 6, 7, 8, 9], flowerColor: '#D9546A', foliage: '#3F6A2D', maintenance: 'high', tags: ['rose', 'flowering', 'traditional'] }),
  T({ id: 'lp-azalea', common: 'Azalea', scientific: 'Rhododendron simsii', form: 'shrub', height: 1.2, spread: 1.2, yearsToMature: 6, growth: 'slow', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -10, climates: ['temperate', 'subtropical'], evergreen: true, flowers: [3, 4, 5], flowerColor: '#E2689A', foliage: '#2F5A2C', maintenance: 'medium', tags: ['azalea', 'japanese', 'flowering'] }),
  T({ id: 'lp-lavender', common: 'Lavender', scientific: 'Lavandula angustifolia', form: 'shrub', height: 0.6, spread: 0.6, yearsToMature: 2, growth: 'medium', sun: 'full', water: 'low', minTempC: -20, climates: ['mediterranean', 'temperate', 'arid'], evergreen: true, flowers: [6, 7, 8], flowerColor: '#8E7CC3', foliage: '#9AA58A', maintenance: 'low', cropId: 'lavender', tags: ['lavender', 'mediterranean', 'drought', 'fragrant'] }),
  T({ id: 'lp-rosemary', common: 'Rosemary', scientific: 'Salvia rosmarinus', form: 'shrub', height: 1, spread: 1, yearsToMature: 3, growth: 'medium', sun: 'full', water: 'low', minTempC: -10, climates: ['mediterranean', 'temperate', 'arid'], evergreen: true, flowers: [2, 3, 4], flowerColor: '#9FB4E0', foliage: '#6E8466', maintenance: 'low', cropId: 'rosemary', tags: ['rosemary', 'mediterranean', 'drought', 'herb'] }),
  T({ id: 'lp-hibiscus', common: 'Hibiscus', scientific: 'Hibiscus rosa-sinensis', form: 'shrub', height: 2.5, spread: 1.8, yearsToMature: 4, growth: 'fast', sun: 'full', water: 'medium', minTempC: 5, climates: ['tropical', 'subtropical'], evergreen: true, flowers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], flowerColor: '#E0403A', foliage: '#3E6B2E', maintenance: 'medium', tags: ['tropical', 'flowering', 'hedge'] }),
  T({ id: 'lp-bougainvillea', common: 'Bougainvillea', scientific: 'Bougainvillea glabra', form: 'climber', height: 6, spread: 4, yearsToMature: 4, growth: 'fast', sun: 'full', water: 'low', minTempC: 0, climates: ['tropical', 'subtropical', 'mediterranean', 'arid'], evergreen: true, flowers: [3, 4, 5, 6, 7, 8, 9, 10], flowerColor: '#C8327A', foliage: '#3F6A2D', maintenance: 'medium', tags: ['climber', 'tropical', 'mediterranean', 'flowering', 'drought'] }),
  T({ id: 'lp-star-jasmine', common: 'Star jasmine', scientific: 'Trachelospermum jasminoides', form: 'climber', height: 4, spread: 3, yearsToMature: 4, growth: 'medium', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -10, climates: ['temperate', 'mediterranean', 'subtropical'], evergreen: true, flowers: [5, 6, 7], flowerColor: '#FFFFFF', foliage: '#2F5A2C', maintenance: 'low', tags: ['climber', 'fragrant', 'screen'] }),
  T({ id: 'lp-bird-of-paradise', common: 'Bird of paradise', scientific: 'Strelitzia reginae', form: 'perennial', height: 1.5, spread: 1.2, yearsToMature: 4, growth: 'slow', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -2, climates: ['tropical', 'subtropical', 'mediterranean'], evergreen: true, flowers: [1, 2, 3, 4, 5, 9, 10, 11, 12], flowerColor: '#F28C28', foliage: '#4A6E46', maintenance: 'low', tags: ['bird-of-paradise', 'tropical', 'architectural'] }),
  T({ id: 'lp-heliconia', common: 'Heliconia', scientific: 'Heliconia psittacorum', form: 'perennial', height: 1.8, spread: 1.2, yearsToMature: 2, growth: 'fast', sun: 'part', water: 'high', minTempC: 10, climates: ['tropical'], evergreen: true, flowers: [4, 5, 6, 7, 8, 9, 10], flowerColor: '#E2553A', foliage: '#4C8A3A', maintenance: 'medium', tags: ['heliconia', 'tropical', 'flowering'] }),
  T({ id: 'lp-monstera', common: 'Monstera', scientific: 'Monstera deliciosa', form: 'perennial', height: 3, spread: 2, yearsToMature: 5, growth: 'medium', sun: 'shade', shadeTolerant: true, water: 'medium', minTempC: 10, climates: ['tropical'], evergreen: true, foliage: '#2F6A3A', maintenance: 'low', indoor: true, cropId: 'monstera', tags: ['monstera', 'tropical', 'indoor'] }),
  T({ id: 'lp-agave', common: 'Agave', scientific: 'Agave attenuata', form: 'succulent', height: 1.2, spread: 1.5, yearsToMature: 6, growth: 'slow', sun: 'full', water: 'low', minTempC: -2, climates: ['arid', 'mediterranean', 'subtropical'], evergreen: true, foliage: '#8DA69A', maintenance: 'low', tags: ['succulent', 'drought', 'architectural', 'sculptural'] }),
  T({ id: 'lp-bamboo-clumping', common: 'Clumping bamboo', scientific: 'Bambusa textilis', form: 'bamboo', height: 8, spread: 2, yearsToMature: 5, growth: 'fast', sun: 'full', shadeTolerant: true, water: 'medium', minTempC: -8, climates: ['tropical', 'subtropical', 'temperate'], evergreen: true, foliage: '#5E8A3A', rootRisk: 'low', maintenance: 'medium', tags: ['bamboo', 'screen', 'privacy', 'japanese', 'tropical'] }),
  T({ id: 'lp-bamboo-running', common: 'Running bamboo', scientific: 'Phyllostachys aurea', form: 'bamboo', height: 7, spread: 5, yearsToMature: 5, growth: 'fast', sun: 'full', water: 'medium', minTempC: -18, climates: ['temperate', 'subtropical'], evergreen: true, foliage: '#7A9A3A', rootRisk: 'high', maintenance: 'high', tags: ['bamboo', 'screen', 'invasive'] }),
  // ---- grasses, groundcovers, perennials, ferns, aquatics
  T({ id: 'lp-fountain-grass', common: 'Fountain grass', scientific: 'Pennisetum alopecuroides', form: 'grass', height: 0.9, spread: 0.9, yearsToMature: 2, growth: 'fast', sun: 'full', water: 'low', minTempC: -20, climates: ['temperate', 'mediterranean', 'subtropical'], evergreen: false, flowers: [7, 8, 9], flowerColor: '#D8CBB0', foliage: '#8A9A5A', maintenance: 'low', tags: ['grass', 'meadow', 'contemporary'] }),
  T({ id: 'lp-mondo-grass', common: 'Mondo grass', scientific: 'Ophiopogon japonicus', form: 'groundcover', height: 0.15, spread: 0.3, yearsToMature: 2, growth: 'slow', sun: 'part', shadeTolerant: true, water: 'medium', minTempC: -15, climates: ['temperate', 'subtropical', 'tropical'], evergreen: true, foliage: '#2E4A2A', maintenance: 'low', tags: ['groundcover', 'japanese', 'moss'] }),
  T({ id: 'lp-moss', common: 'Moss lawn', scientific: 'Bryophyta', form: 'groundcover', height: 0.03, spread: 0.3, yearsToMature: 3, growth: 'slow', sun: 'shade', shadeTolerant: true, water: 'high', minTempC: -20, climates: ['temperate', 'subtropical'], evergreen: true, foliage: '#5A7A35', maintenance: 'medium', tags: ['moss', 'japanese'], estimate: true }),
  T({ id: 'lp-creeping-thyme', common: 'Creeping thyme', scientific: 'Thymus serpyllum', form: 'groundcover', height: 0.08, spread: 0.4, yearsToMature: 2, growth: 'medium', sun: 'full', water: 'low', minTempC: -25, climates: ['temperate', 'mediterranean'], evergreen: true, flowers: [6, 7], flowerColor: '#C48BC8', foliage: '#6E8466', maintenance: 'low', tags: ['groundcover', 'drought', 'mediterranean', 'herb'] }),
  T({ id: 'lp-coneflower', common: 'Coneflower', scientific: 'Echinacea purpurea', form: 'perennial', height: 0.9, spread: 0.5, yearsToMature: 2, growth: 'medium', sun: 'full', water: 'low', minTempC: -30, climates: ['temperate', 'cold'], evergreen: false, flowers: [7, 8, 9], flowerColor: '#C76A9A', foliage: '#4F6F3A', maintenance: 'low', tags: ['meadow', 'native', 'flowering', 'pollinator'] }),
  T({ id: 'lp-hosta', common: 'Hosta', scientific: 'Hosta', form: 'perennial', height: 0.5, spread: 0.8, yearsToMature: 3, growth: 'medium', sun: 'shade', shadeTolerant: true, water: 'high', minTempC: -30, climates: ['temperate', 'cold'], evergreen: false, flowers: [7, 8], flowerColor: '#C6B8E0', foliage: '#4F7A45', maintenance: 'medium', tags: ['shade', 'foliage'] }),
  T({ id: 'lp-tree-fern', common: 'Tree fern', scientific: 'Dicksonia antarctica', form: 'fern', height: 4, spread: 3, yearsToMature: 20, growth: 'slow', sun: 'shade', shadeTolerant: true, water: 'high', minTempC: -5, climates: ['temperate', 'subtropical'], evergreen: true, foliage: '#4A7A35', maintenance: 'medium', tags: ['fern', 'tropical', 'shade'] }),
  T({ id: 'lp-lotus', common: 'Sacred lotus', scientific: 'Nelumbo nucifera', form: 'aquatic', height: 1.2, spread: 1.5, yearsToMature: 2, growth: 'fast', sun: 'full', water: 'high', minTempC: 0, climates: ['tropical', 'subtropical', 'temperate'], evergreen: false, flowers: [6, 7, 8], flowerColor: '#F0A6BE', foliage: '#4F8A45', maintenance: 'medium', tags: ['lotus', 'water', 'modern-thai', 'aquatic'] }),
  T({ id: 'lp-water-lily', common: 'Water lily', scientific: 'Nymphaea', form: 'aquatic', height: 0.1, spread: 1.2, yearsToMature: 2, growth: 'medium', sun: 'full', water: 'high', minTempC: -10, climates: ['tropical', 'subtropical', 'temperate'], evergreen: false, flowers: [5, 6, 7, 8, 9], flowerColor: '#F2E2EA', foliage: '#3F6A35', maintenance: 'low', tags: ['water', 'aquatic', 'japanese'] }),
  T({ id: 'lp-orchid-dendrobium', common: 'Dendrobium orchid', scientific: 'Dendrobium', form: 'perennial', height: 0.6, spread: 0.3, yearsToMature: 3, growth: 'slow', sun: 'part', water: 'medium', minTempC: 12, climates: ['tropical'], evergreen: true, flowers: [1, 2, 3, 10, 11, 12], flowerColor: '#B05FB5', foliage: '#4F7A3B', maintenance: 'medium', indoor: true, tags: ['orchid', 'tropical', 'modern-thai'] }),
  T({ id: 'lp-lawn-grass', common: 'Lawn grass', scientific: 'Poaceae (turf)', form: 'groundcover', height: 0.05, spread: 0.3, yearsToMature: 1, growth: 'fast', sun: 'full', water: 'high', minTempC: -25, climates: ['temperate', 'subtropical', 'tropical', 'mediterranean', 'cold'], evergreen: true, foliage: '#7FA35A', maintenance: 'high', tags: ['lawn'], estimate: true }),
]

export const landscapePlants: LandscapePlant[] = inputs.map((x) => LandscapePlant.parse(x))
const byId = new Map(landscapePlants.map((p) => [p.id, p]))
const byCrop = new Map(landscapePlants.filter((p) => p.cropId).map((p) => [p.cropId as string, p]))

export const getLandscapePlant = (id: string | undefined) => (id ? byId.get(id) : undefined)
export const isLandscapePlant = (thing: string) => byId.has(thing)

/**
 * The design facts for anything planted: a landscape entry, or a crop from the growth catalogue (its own entry when
 * one links to it, otherwise derived from height and spacing).
 */
export function landscapeOf(it: { thing: string; plantId?: string }): LandscapePlant | undefined {
  if (byId.has(it.thing)) return byId.get(it.thing)
  if (it.thing !== 'plant' || !it.plantId) return undefined
  const linked = byCrop.get(it.plantId)
  if (linked) return linked
  const p = getPlant(it.plantId)
  if (!p) return undefined
  const tree = p.category === 'tree' || p.category === 'tree-fruit'
  return LandscapePlant.parse({
    id: `crop:${p.id}`,
    common: p.common,
    scientific: p.scientific,
    form: tree ? 'tree' : p.lifecycle === 'annual' ? 'annual' : 'perennial',
    height: p.heightCm / 100,
    spread: Math.max(0.1, p.spacingCm / 100),
    yearsToMature: tree ? 10 : 1,
    sun: p.dli[0] >= 12 ? 'full' : p.dli[0] >= 6 ? 'part' : 'shade',
    water: p.kc.mid >= 1.05 ? 'high' : p.kc.mid >= 0.8 ? 'medium' : 'low',
    minTempC: p.frostKillC,
    climates: p.frostKillC > 5 ? ['tropical'] : p.frostKillC > -3 ? ['subtropical', 'mediterranean', 'tropical'] : ['temperate', 'mediterranean', 'subtropical'],
    evergreen: false,
    foliage: p.color,
    rootRisk: tree ? 'medium' : 'low',
    tags: [p.category, 'edible'],
    estimate: true,
  })
}
