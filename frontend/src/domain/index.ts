import * as plot from './plot'
import * as seedling from './seedling'
import * as growth from './growth'
import * as pest from './pest'
import * as soil from './soil'
import * as photo from './photo'
import * as water from './water'
import * as fertilizer from './fertilizer'
import * as transplant from './transplant'
import * as death from './death'
import * as species from './species'
import * as supplier from './supplier'
import * as zone from './zone'
import * as climate from './climate'
import * as pruning from './pruning'
import * as stake from './stake'
import * as mulch from './mulch'
import * as mulchreq from './mulchreq'
import * as root from './root'
import * as canopy from './canopy'
import * as seed from './seed'

const DOMAINS = {
  plot,
  seedling,
  growth,
  pest,
  soil,
  photo,
  water,
  fertilizer,
  transplant,
  death,
  species,
  supplier,
  zone,
  climate,
  pruning,
  stake,
  mulch,
  mulchreq,
  root,
  canopy,
  seed,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
