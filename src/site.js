import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const project = fileURLToPath(new URL('..', import.meta.url))
const modules = join(project, 'node_modules')

export const viewer = join(project, 'viewer')

export const vendor = {
  'chess.js': ['chess.js/dist/esm/chess.js', 'chess.js/LICENSE'],
  'd3-force.js': ['d3-force/dist/d3-force.mjs', 'd3-force/LICENSE'],
  'd3-dispatch.js': ['d3-dispatch/dist/d3-dispatch.mjs', 'd3-dispatch/LICENSE'],
  'd3-quadtree.js': ['d3-quadtree/dist/d3-quadtree.mjs', 'd3-quadtree/LICENSE'],
  'd3-timer.js': ['d3-timer/dist/d3-timer.mjs', 'd3-timer/LICENSE']
}

export const vendorFile = name => (vendor[name] ? join(modules, vendor[name][0]) : null)

export const vendorLicense = name => join(modules, vendor[name][1])

export const vendorLicenseName = name => `${name.replace(/\.js$/, '')}.LICENSE.txt`
