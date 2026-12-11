import { defineConfig } from 'vite'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Só agrupamos manualmente as libs que (a) são realmente necessárias já no
// primeiro carregamento (React, roteador, Supabase, Dexie — usadas antes de
// qualquer tela lazy renderizar) e (b) mudam bem menos que o código do app,
// então ficam cacheadas no navegador entre deploys.
//
// @tabler/icons-react, recharts e as libs de PDF ficam de fora de propósito:
// o code-splitting automático do Vite já separa cada uma por tela lazy e,
// nesse processo, faz um tree-shake correto (só entra no bundle o ícone que
// aquela tela específica importa). Forçá-las num chunk único faz o bundler
// perder esse tree-shake e incluir a biblioteca inteira — testado e revertido.
function manualChunks(id) {
  if (!id.includes('node_modules')) return undefined

  if (
    id.includes('react-router-dom') ||
    /[\\/]node_modules[\\/]react[\\/]/.test(id) ||
    id.includes('node_modules/react-dom')
  ) {
    return 'vendor-react'
  }
  if (id.includes('@supabase')) return 'vendor-supabase'
  if (id.includes('node_modules/dexie')) return 'vendor-dexie'

  return undefined
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name:'campo-offline-shell',apply:'build',
      generateBundle(_,bundle){
        const template=readFileSync(new URL('./public/sw.js',import.meta.url),'utf8')
        const assets=Object.keys(bundle).filter(p=>p.startsWith('assets/')).map(p=>'/'+p).sort()
        const version=createHash('sha256').update(template+JSON.stringify(assets)).digest('hex').slice(0,16)
        this.emitFile({type:'asset',fileName:'sw.js',source:'const BUILD_VERSION = '+JSON.stringify(version)+'\nconst BUILD_ASSETS = '+JSON.stringify(assets)+'\n'+template})
      }
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
})
