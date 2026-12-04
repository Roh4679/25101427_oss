import { imageUrl } from '../lib/util'

export default function Avatar({ path, name, size = 28 }) {
  const style = { width: size, height: size, fontSize: size * 0.45 }
  if (path) return <img className="avatar" style={style} src={imageUrl(path)} alt="" />
  return <span className="avatar" style={style} aria-hidden="true">{name?.[0] ?? '?'}</span>
}
