const easternClock=new Intl.DateTimeFormat('en-US',{
 timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'
});

export const CONTEXT_LOOKBACK_BARS=3;
export const CONTEXT_FEATURES=['trend','relativeVolume','session'];

export function buildMarketContexts(bars,stepMs,bandRatio){
 const epochs=bars.map(bar=>Date.parse(bar.time));
 let contiguous=0;
 return bars.map((bar,index)=>{
  contiguous=epochs[index]-epochs[index-1]===stepMs?contiguous+1:0;
  const epoch=epochs[index];
  if(!Number.isFinite(epoch))return null;
  const [hour,minute]=easternClock.format(epoch).split(':').map(Number);
  const etMinute=hour*60+minute;
  let session='outsideRegularHours';
  if(etMinute>=570&&etMinute<960){
   session=etMinute<630?'openingHour':etMinute<900?'midSession':'closingHour';
  }

  let trend=null,trendReturn=null,relativeVolume=null,volumeRatio=null;
  if(contiguous>=CONTEXT_LOOKBACK_BARS){
   const previous=bars.slice(index-CONTEXT_LOOKBACK_BARS,index);
   const trendPerBar=(bar.close/previous[0].close)**(1/CONTEXT_LOOKBACK_BARS)-1;
   if(Number.isFinite(trendPerBar)){
    trendReturn=trendPerBar;
    trend=trendPerBar>bandRatio?'up':trendPerBar<-bandRatio?'down':'flat';
   }
   const averageVolume=previous.reduce((sum,row)=>sum+row.volume,0)/CONTEXT_LOOKBACK_BARS;
   if(averageVolume>0&&Number.isFinite(bar.volume)){
    volumeRatio=bar.volume/averageVolume;
    relativeVolume=volumeRatio>=1.5?'high':volumeRatio<0.75?'low':'typical';
   }
  }
  return {completedAt:new Date(epoch+stepMs).toISOString(),trend,trendReturn,relativeVolume,volumeRatio,session};
 });
}
