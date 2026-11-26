const jwt = require('jsonwebtoken');
function protect(req , res , next){
    try{
        const authHeader = req.headers.authorization;
        if(!authHeader || !authHeader.startWith('Bearer')){
            return res.status(401).json({
                success : false,
                err: 'you are not login '
            })
        }
        const token = authHeader.split('')[1];
        const decoded = jwt.verify(token , process.env.JWT_SECRET);
        req.user = {id: decoded.id };
        next()
    }
    catch(err){
        res.status(500).json({
            success: false,
            err: 'invalid or expired token'
        })

    }
}
module.exports = protect;

