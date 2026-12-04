import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './lib/auth'
import { configured } from './lib/supabase'
import './styles.css'

createRoot(document.getElementById('root')).render(
  configured ? (
    <BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter>
  ) : (
    <main className="card setup">
      <h1>Supabase 설정이 필요합니다</h1>
      <p><code>.env.example</code>을 <code>.env</code>로 복사해 URL과 anon 키를 입력한 뒤 다시 실행해 주세요. 자세한 순서는 README에 있습니다.</p>
    </main>
  ),
)
