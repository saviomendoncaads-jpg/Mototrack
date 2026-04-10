// Permite importar arquivos .geojson e .json como módulos tipados
declare module '*.geojson' {
  import type { FeatureCollection, Geometry } from 'geojson'
  const value: FeatureCollection<Geometry>
  export default value
}
