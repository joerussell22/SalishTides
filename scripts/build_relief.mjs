// Render the actual georeferenced hillshade raster samples in the two chart palettes.
// Usage: node scripts/build_relief.mjs <output folder> <folder with both raw PNGs>
// The source PNGs stay outside version control per the repository raster policy.
// Input: USGS The National Map, USGSShadedReliefOnly, ArcGIS export in EPSG:3857
// wa-relief.png, 1536x960, -13992859.99271,5677301.04587,-12968720.67742,6317388.11793
// sound-relief.png, 2048x1792, -13898238.4255,5853525.8721,-13397300.7170,6291846.3671
// No network at build time or run time. This is land shading, never a depth or access mask.
import {execFileSync} from 'node:child_process';
import {mkdirSync,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const output=resolve(process.argv[2] || resolve(here,'../site/assets/relief'));
const input=resolve(process.argv[3] || resolve(here,'../../qa'));
mkdirSync(output,{recursive:true});
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(v,b));
const mix=(a,b,t)=>a+(b-a)*t;
function render(name,w,h,west,east){
  const v=execFileSync('ffmpeg',['-v','error','-i',resolve(input,name+'-relief.png'),'-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],{maxBuffer:w*h+2048});
  if(v.length!==w*h) throw Error('Unexpected grid size');
  // Local illumination and the regional average let details survive downsampling.
  const stride=w+1,sum=new Float64Array(stride*(h+1));
  for(let y=0;y<h;y++) {
    let row=0;
    for(let x=0;x<w;x++){
      row+=v[y*w+x];
      sum[(y+1)*stride+x+1]=row+sum[y*stride+x+1];
    }
  }
  function avg(x,y,r){
    const l=Math.max(0,x-r),t=Math.max(0,y-r),b=Math.min(h,y+r+1),a=Math.min(w,x+r+1);
    return (sum[b*stride+a]-sum[t*stride+a]-sum[b*stride+l]+sum[t*stride+l])/((a-l)*(b-t));
  }
  // Fade from cedar and sage to ochre east of the Cascades. The wash is
  // purely decorative, with no implied vegetation, land status or elevation scale.
  const palettes={
    light:[[203,209,179],[237,216,174],[83,131,104],[173,126,80],[255,249,221],[43,78,64]],
    dark:[[41,67,58],[82,70,48],[23,53,44],[65,57,43],[124,155,124],[6,22,21]]
  };
  for(const [mode,[flat,sand,wood,ochre,hi,lo]] of Object.entries(palettes)){
    const rgb=Buffer.alloc(w*h*3);
    for(let x=0;x<w;x++){
      const eastness=clamp((mix(west,east,x/w)+121.3)/1.75);
      const dry=eastness*eastness*(3-2*eastness);
      for(let y=0;y<h;y++){
        const i=y*w+x, tone=v[i], near=avg(x,y,4), broad=avg(x,y,23);
        const upland=clamp((255-broad)/39)*.7+clamp((255-near)/38)*.3;
        const d=(tone-near)*.66+(tone-broad)*.34;
        const light=clamp(d/45,0,.92), shade=clamp(-d/65,0,.90);
        for(let j=0;j<3;j++){
          const base=mix(mix(flat[j],sand[j],dry),mix(wood[j],ochre[j],dry),upland);
          rgb[3*i+j]=Math.round(mix(mix(base,lo[j],shade),hi[j],light));
        }
      }
    }
    const dest=resolve(output,name+'-'+mode+'.webp');
    execFileSync('ffmpeg',['-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-i','pipe:0','-frames:v','1','-c:v','libwebp','-quality',mode==='light'?'79':'82','-compression_level','5',dest],{input:rgb});
    console.log(name,mode,statSync(dest).size);
  }
}
render('wa',1536,960,-125.7,-116.5);
render('sound',2048,1792,-124.85,-120.35);
