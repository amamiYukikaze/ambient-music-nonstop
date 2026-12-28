export const generationFields={crossfade:['跨曲渐变','秒',0,15,1]};
const copy=value=>structuredClone(value),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export class SettingsDraft{
 constructor(response){this.load(response);}
 load(response){this.revision=response.revision;this.base={settings:{cacheLimit:response.config.settings.cacheLimit,priority:response.config.settings.priority,crossfade:response.config.settings.crossfade}};this.value=copy(this.base);}
 get dirty(){return !equal(this.base,this.value);}
 get payload(){return {settings:this.value.settings};}
}
