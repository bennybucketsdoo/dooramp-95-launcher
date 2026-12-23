import {app} from 'electron'
import {join} from 'node:path'
import {LauncherUpdates} from './launcher-updates'

if(!app.isPackaged&&process.env.DOORAMP_TEST_PROFILE)app.setPath('userData',require('node:path').resolve(process.env.DOORAMP_TEST_PROFILE))
if(!app.requestSingleInstanceLock())app.quit()
else{
  let archive:string|undefined
  if(app.isPackaged){
    try{archive=new LauncherUpdates(app.getPath('userData')).pick()}catch{}
  }
  if(archive)require(join(archive,'out','main.js'))
  else require('./main')
}
