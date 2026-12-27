export default function MemberProfilePrivacy(){
 return <div className="mp-privacy-details">
  <section className="mp-privacy-shown">
   <strong>Shown to signed-in members</strong>
   <ul><li>Your chosen driver name or gamertag</li><li>Nationality</li><li>Racing platforms</li><li>Primary simulator</li><li>Your profile picture, after you accept the picture rules and upload or publish it</li></ul>
  </section>
  <section className="mp-privacy-hidden">
   <strong>Not shown on your driver profile</strong>
   <ul><li>Email address and sign-in details</li><li>Gamertags you haven't chosen to display</li><li>Linked Discord account</li><li>Warnings and restrictions</li><li>Private racing records</li></ul>
  </section>
  <p>Your existing private picture stays private until you choose to publish it under the picture rules.</p>
 </div>
}
