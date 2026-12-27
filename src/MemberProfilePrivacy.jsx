export default function MemberProfilePrivacy(){
 return <div className="mp-privacy-details">
  <section className="mp-privacy-shown">
   <strong>Shown to signed-in members</strong>
   <ul><li>Your chosen driver name or gamertag</li><li>Nationality</li><li>Racing platforms</li><li>Primary simulator</li></ul>
  </section>
  <section className="mp-privacy-hidden">
   <strong>Not shown on your driver profile</strong>
   <ul><li>Email address and sign-in details</li><li>Gamertags you haven't chosen to display</li><li>Linked Discord account</li><li>Warnings and restrictions</li><li>Private racing records</li></ul>
  </section>
  <p>For now, only you can see your profile picture.</p>
 </div>
}
