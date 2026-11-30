import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './lib/firebase'
import './style.css'
import { installAudioUnlock } from './lib/sounds'
import { startBibleContentSync } from './lib/bibleContent'

installAudioUnlock()
startBibleContentSync()
createApp(App).use(router).mount('#app')
